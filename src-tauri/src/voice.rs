use futures_util::StreamExt;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::HashMap;
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Emitter, State};
use tokio::io::AsyncWriteExt;
use tokio::process::Command;
use tokio::sync::Notify;

use crate::audit::{log_event, AuditEventInput};
use crate::memory::MemoryDb;
use crate::ollama::shared_http_client;

const MAX_TTS_CHARS: usize = 4_000;
const MAX_STT_WAV_BYTES: usize = 10 * 1024 * 1024;
const DOWNLOAD_EXTRA_CAP_BYTES: u64 = 16 * 1024 * 1024;
const DOWNLOAD_PROGRESS_EVENT: &str = "voice://download-progress";
const TAMIL_MISSING_MESSAGE: &str = "No Windows Tamil voice is installed on this PC. Install Tamil Speech in Windows Settings → Time & language → Speech to enable Tamil read-aloud.";

#[derive(Debug, Clone)]
struct SttModelSpec {
    id: &'static str,
    name: &'static str,
    filename: &'static str,
    url: &'static str,
    size_bytes: u64,
    sha256: &'static str,
    languages: &'static str,
    recommended_for_tamil: bool,
    notes: &'static str,
}

/// Official multilingual whisper.cpp GGML models (MIT-licensed upstream).
/// SHA-256 OIDs and byte sizes verified against Hugging Face API:
/// https://huggingface.co/api/models/ggerganov/whisper.cpp/tree/main
/// No English-only (`.en`) models are included so Tamil remains supported.
const STT_MODEL_CATALOG: &[SttModelSpec] = &[
    SttModelSpec {
        id: "base",
        name: "Whisper Base (Multilingual)",
        filename: "ggml-base.bin",
        url: "https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-base.bin",
        size_bytes: 147_951_465,
        sha256: "60ed5bc3dd14eea856493d334349b405782ddcaf0028d4b5df4088345fba2efe",
        languages: "Multilingual (English, Tamil, 99 languages)",
        recommended_for_tamil: false,
        notes: "Fastest download (~141 MB). Good for English; fair for Tamil.",
    },
    SttModelSpec {
        id: "small",
        name: "Whisper Small (Multilingual)",
        filename: "ggml-small.bin",
        url: "https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-small.bin",
        size_bytes: 487_601_967,
        sha256: "1be3a9b2063867b937e64e2ec7483364a79917e157fa98c5d94b5c1fffea987b",
        languages: "Multilingual (English, Tamil, 99 languages)",
        recommended_for_tamil: true,
        notes: "Recommended for Tamil accuracy (~465 MB). Runs locally on CPU.",
    },
];

pub struct VoiceState {
    cancel_notify: Mutex<Option<Arc<Notify>>>,
    stt_cancel: Mutex<Option<Arc<Notify>>>,
    download_cancels: Mutex<HashMap<String, Arc<Notify>>>,
    models_dir: Mutex<Option<PathBuf>>,
}

impl Default for VoiceState {
    fn default() -> Self {
        Self {
            cancel_notify: Mutex::new(None),
            stt_cancel: Mutex::new(None),
            download_cancels: Mutex::new(HashMap::new()),
            models_dir: Mutex::new(None),
        }
    }
}

impl VoiceState {
    pub fn init_from_data_dir(&self, data_dir: &Path) {
        if let Ok(mut guard) = self.models_dir.lock() {
            *guard = Some(data_dir.join("voice-models"));
        }
    }

    fn models_dir(&self) -> Result<PathBuf, String> {
        let guard = self
            .models_dir
            .lock()
            .map_err(|_| "Voice state lock error.".to_string())?;
        guard
            .clone()
            .ok_or_else(|| "Voice models directory is not initialized.".to_string())
    }

    fn begin_tts(&self) -> Arc<Notify> {
        let notify = Arc::new(Notify::new());
        if let Ok(mut guard) = self.cancel_notify.lock() {
            if let Some(prev) = guard.take() {
                prev.notify_waiters();
            }
            *guard = Some(notify.clone());
        }
        notify
    }

    pub fn cancel_current(&self) {
        if let Ok(mut guard) = self.cancel_notify.lock() {
            if let Some(notify) = guard.take() {
                notify.notify_waiters();
            }
        }
    }

    fn begin_stt(&self) -> Arc<Notify> {
        let notify = Arc::new(Notify::new());
        if let Ok(mut guard) = self.stt_cancel.lock() {
            if let Some(prev) = guard.take() {
                prev.notify_waiters();
            }
            *guard = Some(notify.clone());
        }
        notify
    }

    pub fn cancel_stt(&self) {
        if let Ok(mut guard) = self.stt_cancel.lock() {
            if let Some(notify) = guard.take() {
                notify.notify_waiters();
            }
        }
    }

    fn begin_download(&self, model_id: &str) -> Result<Arc<Notify>, String> {
        let notify = Arc::new(Notify::new());
        let mut guard = self
            .download_cancels
            .lock()
            .map_err(|_| "Voice download lock error.".to_string())?;
        if guard.contains_key(model_id) {
            return Err("This model is already downloading.".to_string());
        }
        guard.insert(model_id.to_string(), notify.clone());
        Ok(notify)
    }

    fn finish_download(&self, model_id: &str) {
        if let Ok(mut guard) = self.download_cancels.lock() {
            guard.remove(model_id);
        }
    }

    pub fn cancel_download(&self, model_id: &str) {
        if let Ok(guard) = self.download_cancels.lock() {
            if let Some(notify) = guard.get(model_id) {
                notify.notify_waiters();
            }
        }
    }
}

struct DownloadGuard<'a> {
    state: &'a VoiceState,
    model_id: String,
}

impl Drop for DownloadGuard<'_> {
    fn drop(&mut self) {
        self.state.finish_download(&self.model_id);
    }
}

struct TempFileGuard(PathBuf);

impl Drop for TempFileGuard {
    fn drop(&mut self) {
        let _ = std::fs::remove_file(&self.0);
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SttModelInfo {
    pub id: String,
    pub name: String,
    pub filename: String,
    pub size_bytes: u64,
    pub sha256: String,
    pub languages: String,
    pub recommended_for_tamil: bool,
    pub notes: String,
    pub installed: bool,
    pub size_on_disk: u64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SttModelsStatus {
    pub models: Vec<SttModelInfo>,
    pub whisper_cli_available: bool,
    pub whisper_cli_path: Option<String>,
    pub models_dir: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DownloadProgressPayload {
    pub model_id: String,
    pub downloaded_bytes: u64,
    pub total_bytes: u64,
    pub percent: u8,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SttTranscriptionResult {
    pub text: String,
    pub model_id: String,
    pub language: String,
    pub duration_ms: u64,
}

fn find_model_spec(model_id: &str) -> Result<&'static SttModelSpec, String> {
    STT_MODEL_CATALOG
        .iter()
        .find(|m| m.id == model_id)
        .ok_or_else(|| format!("Unknown speech model '{model_id}'."))
}

fn normalize_stt_language(language: &str) -> Result<&'static str, String> {
    match language.trim().to_ascii_lowercase().as_str() {
        "auto" | "" => Ok("auto"),
        "en" | "en-us" | "en-in" | "en-gb" => Ok("en"),
        "ta" | "ta-in" | "ta-lk" => Ok("ta"),
        other => Err(format!(
            "Unsupported speech language '{other}'. Choose auto, English (en), or Tamil (ta)."
        )),
    }
}

fn validate_wav_bytes(wav_bytes: &[u8]) -> Result<(), String> {
    if wav_bytes.len() > MAX_STT_WAV_BYTES {
        return Err(format!(
            "Audio recording exceeds the {} MB limit ({} bytes). Please keep recordings shorter.",
            MAX_STT_WAV_BYTES / (1024 * 1024),
            wav_bytes.len()
        ));
    }
    if wav_bytes.len() < 44 || &wav_bytes[..4] != b"RIFF" || &wav_bytes[8..12] != b"WAVE" {
        return Err("Invalid audio format: expected a RIFF/WAVE recording.".to_string());
    }
    Ok(())
}

fn bytes_to_hex(bytes: &[u8]) -> String {
    let mut out = String::with_capacity(bytes.len() * 2);
    for b in bytes {
        use std::fmt::Write as _;
        let _ = write!(&mut out, "{b:02x}");
    }
    out
}

fn verify_and_commit_part_file(
    part_path: &Path,
    final_path: &Path,
    expected_sha256: &str,
) -> Result<u64, String> {
    let mut file = std::fs::File::open(part_path)
        .map_err(|err| format!("Failed to open downloaded model file: {err}"))?;
    let mut hasher = Sha256::new();
    let mut buf = [0u8; 64 * 1024];
    let mut total: u64 = 0;

    loop {
        let n = file
            .read(&mut buf)
            .map_err(|err| format!("Failed to read downloaded model file: {err}"))?;
        if n == 0 {
            break;
        }
        hasher.update(&buf[..n]);
        total += n as u64;
    }
    drop(file);

    let actual = bytes_to_hex(&hasher.finalize());
    if !actual.eq_ignore_ascii_case(expected_sha256) {
        let _ = std::fs::remove_file(part_path);
        return Err(format!(
            "Model checksum mismatch (expected {expected_sha256}, got {actual}). Partial file removed."
        ));
    }

    if final_path.exists() {
        let _ = std::fs::remove_file(final_path);
    }
    std::fs::rename(part_path, final_path).map_err(|err| {
        let _ = std::fs::remove_file(part_path);
        format!("Failed to finalize model file: {err}")
    })?;
    Ok(total)
}

fn locate_whisper_cli(models_dir: &Path) -> Option<PathBuf> {
    #[cfg(target_os = "windows")]
    let names = ["whisper-cli.exe", "main.exe"];
    #[cfg(not(target_os = "windows"))]
    let names = ["whisper-cli", "main"];

    let bin_dir = models_dir.join("bin");
    for name in names {
        let candidate = bin_dir.join(name);
        if candidate.is_file() {
            return Some(candidate);
        }
    }

    if let Ok(exe) = std::env::current_exe() {
        if let Some(exe_dir) = exe.parent() {
            for name in names {
                let direct = exe_dir.join(name);
                if direct.is_file() {
                    return Some(direct);
                }
                let nested = exe_dir.join("bin").join(name);
                if nested.is_file() {
                    return Some(nested);
                }
            }
        }
    }

    if let Ok(path_var) = std::env::var("PATH") {
        for dir in std::env::split_paths(&path_var) {
            for name in names {
                let candidate = dir.join(name);
                if candidate.is_file() {
                    return Some(candidate);
                }
            }
        }
    }

    None
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WindowsVoiceInfo {
    pub id: String,
    pub name: String,
    pub language: String,
    pub gender: String,
    pub engine: String, // "onecore" | "sapi"
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WindowsVoiceList {
    pub voices: Vec<WindowsVoiceInfo>,
    pub has_tamil_voice: bool,
    pub tamil_notice: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TtsAudioResult {
    pub wav_bytes: Vec<u8>,
    pub voice_name: String,
    pub language: String,
    pub engine: String,
    pub truncated: bool,
}

pub fn contains_tamil_script(text: &str) -> bool {
    text.chars().any(|c| ('\u{0B80}'..='\u{0BFF}').contains(&c))
}

/// Strip fenced code blocks, Markdown punctuation, and URLs so TTS reads cleanly.
pub fn strip_markdown_for_speech(raw: &str) -> (String, bool) {
    let mut out = String::with_capacity(raw.len().min(MAX_TTS_CHARS));
    let mut in_fence = false;

    for line in raw.lines() {
        let trimmed = line.trim();
        if trimmed.starts_with("```") {
            in_fence = !in_fence;
            if in_fence {
                out.push_str(" Code block omitted. ");
            }
            continue;
        }
        if in_fence {
            continue;
        }

        let clean_line = trimmed
            .trim_start_matches(['#', '>', '-', '*', ' '])
            .replace(['*', '_', '`'], "");
        if !clean_line.is_empty() {
            out.push_str(&clean_line);
            out.push(' ');
        }
    }

    let collapsed = out.split_whitespace().collect::<Vec<_>>().join(" ");
    let mut chars = collapsed.chars();
    let limited: String = chars.by_ref().take(MAX_TTS_CHARS).collect();
    let truncated = chars.next().is_some();
    (limited, truncated)
}

pub fn pick_voice<'a>(
    voices: &'a [WindowsVoiceInfo],
    requested_voice_id: Option<&str>,
    needs_tamil: bool,
) -> Result<&'a WindowsVoiceInfo, String> {
    if needs_tamil {
        if let Some(req) = requested_voice_id.filter(|s| !s.trim().is_empty()) {
            if let Some(v) = voices.iter().find(|v| v.id == req) {
                if v.language.to_ascii_lowercase().starts_with("ta") {
                    return Ok(v);
                }
            }
        }
        if let Some(ta) = voices
            .iter()
            .find(|v| v.language.to_ascii_lowercase().starts_with("ta"))
        {
            return Ok(ta);
        }
        return Err(TAMIL_MISSING_MESSAGE.to_string());
    }

    if let Some(req) = requested_voice_id.filter(|s| !s.trim().is_empty()) {
        if let Some(v) = voices.iter().find(|v| v.id == req) {
            return Ok(v);
        }
    }

    // Prefer Indian/US English OneCore voices first, then SAPI fallback
    voices
        .iter()
        .find(|v| v.engine == "onecore" && v.language.to_ascii_lowercase().starts_with("en"))
        .or_else(|| voices.iter().find(|v| v.engine == "onecore"))
        .or_else(|| voices.first())
        .ok_or_else(|| "No Windows speech voices are installed on this PC.".to_string())
}

#[cfg(target_os = "windows")]
async fn list_windows_voices_inner() -> Result<Vec<WindowsVoiceInfo>, String> {
    let script = r#"
$ErrorActionPreference = 'SilentlyContinue'
$out = @()
try {
  [void][Windows.Media.SpeechSynthesis.SpeechSynthesizer, Windows.Media.SpeechSynthesis, ContentType=WindowsRuntime]
  foreach ($v in [Windows.Media.SpeechSynthesis.SpeechSynthesizer]::AllVoices) {
    $out += [pscustomobject]@{
      id = "onecore:" + $v.Id
      name = [string]$v.DisplayName
      language = [string]$v.Language
      gender = [string]$v.Gender
      engine = "onecore"
    }
  }
} catch {}
try {
  Add-Type -AssemblyName System.Speech
  $s = New-Object System.Speech.Synthesis.SpeechSynthesizer
  foreach ($iv in $s.GetInstalledVoices()) {
    if ($iv.Enabled) {
      $vi = $iv.VoiceInfo
      $out += [pscustomobject]@{
        id = "sapi:" + $vi.Id
        name = [string]$vi.Name
        language = [string]$vi.Culture.Name
        gender = [string]$vi.Gender
        engine = "sapi"
      }
    }
  }
  $s.Dispose()
} catch {}
$out | ConvertTo-Json -Compress -Depth 3
"#;

    let output = Command::new("powershell.exe")
        .args(["-NoProfile", "-NonInteractive", "-Command", script])
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .kill_on_drop(true)
        .output()
        .await
        .map_err(|err| format!("Failed to query Windows speech voices: {err}"))?;

    if !output.status.success() {
        return Err("Windows speech voice query returned an error.".to_string());
    }

    let raw = String::from_utf8_lossy(&output.stdout).trim().to_string();
    if raw.is_empty() || raw == "null" {
        return Ok(Vec::new());
    }

    if raw.starts_with('{') {
        let single: WindowsVoiceInfo = serde_json::from_str(&raw)
            .map_err(|err| format!("Invalid Windows voice metadata: {err}"))?;
        return Ok(vec![single]);
    }

    serde_json::from_str::<Vec<WindowsVoiceInfo>>(&raw)
        .map_err(|err| format!("Invalid Windows voice list: {err}"))
}

#[cfg(not(target_os = "windows"))]
async fn list_windows_voices_inner() -> Result<Vec<WindowsVoiceInfo>, String> {
    Ok(Vec::new())
}

#[cfg(target_os = "windows")]
async fn synthesize_wav_windows(
    text: &str,
    voice: &WindowsVoiceInfo,
    cancel: &Arc<Notify>,
) -> Result<Vec<u8>, String> {
    let temp_wav = std::env::temp_dir().join(format!(
        "studio_ai_tts_{}_{}.wav",
        std::process::id(),
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_millis())
            .unwrap_or(0)
    ));
    let wav_path_str = temp_wav.to_string_lossy().to_string();

    // User text is piped strictly via UTF-8 stdin (never interpolated into script source).
    let script = r#"
$ErrorActionPreference = 'Stop'
[Console]::InputEncoding = [System.Text.Encoding]::UTF8
$text = [Console]::In.ReadToEnd()
$outPath = $env:STUDIO_TTS_OUT
$voiceName = $env:STUDIO_TTS_VOICE
$engine = $env:STUDIO_TTS_ENGINE

if ([string]::IsNullOrWhiteSpace($text)) { exit 2 }

if ($engine -eq 'onecore') {
  Add-Type -AssemblyName System.Runtime.WindowsRuntime
  [void][Windows.Media.SpeechSynthesis.SpeechSynthesizer, Windows.Media.SpeechSynthesis, ContentType=WindowsRuntime]
  [void][Windows.Storage.Streams.DataReader, Windows.Storage.Streams, ContentType=WindowsRuntime]
  $asTaskGeneric = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
    $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1'
  })[0]
  function AwaitOp($op, $type) {
    $task = $asTaskGeneric.MakeGenericMethod($type).Invoke($null, @($op))
    $task.Wait() | Out-Null
    return $task.Result
  }

  $synth = New-Object Windows.Media.SpeechSynthesis.SpeechSynthesizer
  $match = [Windows.Media.SpeechSynthesis.SpeechSynthesizer]::AllVoices | Where-Object { $_.DisplayName -eq $voiceName } | Select-Object -First 1
  if ($null -ne $match) { $synth.Voice = $match }

  $stream = AwaitOp ($synth.SynthesizeTextToStreamAsync($text)) ([Windows.Media.SpeechSynthesis.SpeechSynthesisStream])
  $size = [uint32]$stream.Size
  $reader = New-Object Windows.Storage.Streams.DataReader($stream.GetInputStreamAt(0))
  $null = AwaitOp ($reader.LoadAsync($size)) ([uint32])
  $bytes = New-Object byte[] $size
  $reader.ReadBytes($bytes)
  [System.IO.File]::WriteAllBytes($outPath, $bytes)
  $reader.Dispose()
  $stream.Dispose()
  $synth.Dispose()
} else {
  Add-Type -AssemblyName System.Speech
  $synth = New-Object System.Speech.Synthesis.SpeechSynthesizer
  if (-not [string]::IsNullOrWhiteSpace($voiceName)) {
    try { $synth.SelectVoice($voiceName) } catch {}
  }
  $synth.SetOutputToWaveFile($outPath)
  $synth.Speak($text)
  $synth.SetOutputToNull()
  $synth.Dispose()
}
"#;

    let mut child = Command::new("powershell.exe")
        .args(["-NoProfile", "-NonInteractive", "-Command", script])
        .env("STUDIO_TTS_OUT", &wav_path_str)
        .env("STUDIO_TTS_VOICE", &voice.name)
        .env("STUDIO_TTS_ENGINE", &voice.engine)
        .stdin(Stdio::piped())
        .stdout(Stdio::null())
        .stderr(Stdio::piped())
        .kill_on_drop(true)
        .spawn()
        .map_err(|err| format!("Failed to start Windows speech synthesizer: {err}"))?;

    if let Some(mut stdin) = child.stdin.take() {
        let _ = stdin.write_all(text.as_bytes()).await;
        let _ = stdin.shutdown().await;
    }

    let wait_res = tokio::select! {
        _ = cancel.notified() => {
            let _ = child.kill().await;
            let _ = std::fs::remove_file(&temp_wav);
            return Err("Speech cancelled.".to_string());
        }
        res = tokio::time::timeout(std::time::Duration::from_secs(30), child.wait()) => res,
    };

    match wait_res {
        Ok(Ok(status)) if status.success() => {}
        Ok(Ok(_)) => {
            let _ = std::fs::remove_file(&temp_wav);
            return Err("Windows speech synthesis failed.".to_string());
        }
        Ok(Err(err)) => {
            let _ = std::fs::remove_file(&temp_wav);
            return Err(format!("Windows speech process error: {err}"));
        }
        Err(_) => {
            let _ = child.kill().await;
            let _ = std::fs::remove_file(&temp_wav);
            return Err("Windows speech synthesis timed out after 30 seconds.".to_string());
        }
    }

    let bytes = std::fs::read(&temp_wav)
        .map_err(|err| format!("Failed to read synthesized WAV audio: {err}"))?;
    let _ = std::fs::remove_file(&temp_wav);

    if bytes.len() < 44 || &bytes[..4] != b"RIFF" || &bytes[8..12] != b"WAVE" {
        return Err("Windows speech synthesizer did not produce valid WAV audio.".to_string());
    }

    Ok(bytes)
}

#[cfg(not(target_os = "windows"))]
async fn synthesize_wav_windows(
    _text: &str,
    _voice: &WindowsVoiceInfo,
    _cancel: &Arc<Notify>,
) -> Result<Vec<u8>, String> {
    Err("Windows speech synthesis is only available on Windows.".to_string())
}

#[tauri::command]
pub async fn voice_list_windows_voices() -> Result<WindowsVoiceList, String> {
    let voices = list_windows_voices_inner().await?;
    let has_tamil_voice = voices
        .iter()
        .any(|v| v.language.to_ascii_lowercase().starts_with("ta"));
    let tamil_notice = if has_tamil_voice {
        None
    } else {
        Some(TAMIL_MISSING_MESSAGE.to_string())
    };
    Ok(WindowsVoiceList {
        voices,
        has_tamil_voice,
        tamil_notice,
    })
}

#[tauri::command]
pub async fn voice_synthesize_windows(
    state: State<'_, VoiceState>,
    db: State<'_, MemoryDb>,
    text: String,
    voice_id: Option<String>,
    language: Option<String>,
) -> Result<TtsAudioResult, String> {
    let (clean, truncated) = strip_markdown_for_speech(&text);
    if clean.is_empty() {
        return Err("Nothing readable to speak.".to_string());
    }

    let needs_tamil = language
        .as_deref()
        .map(|l| l.to_ascii_lowercase().starts_with("ta"))
        .unwrap_or(false)
        || contains_tamil_script(&clean);

    let voices = list_windows_voices_inner().await?;
    let chosen = match pick_voice(&voices, voice_id.as_deref(), needs_tamil) {
        Ok(v) => v,
        Err(msg) => {
            log_event(
                &db,
                AuditEventInput {
                    category: "system".to_string(),
                    event_type: "voice.tts_unavailable".to_string(),
                    actor: "automatic".to_string(),
                    status: "error".to_string(),
                    summary: msg.clone(),
                    error_code: Some(if needs_tamil { "NO_TAMIL_VOICE" } else { "NO_VOICE" }.to_string()),
                    ..Default::default()
                },
            );
            return Err(msg);
        }
    };

    let cancel = state.begin_tts();
    let wav_bytes = synthesize_wav_windows(&clean, chosen, &cancel).await?;

    log_event(
        &db,
        AuditEventInput {
            category: "system".to_string(),
            event_type: "voice.tts".to_string(),
            actor: "user_direct".to_string(),
            status: "success".to_string(),
            summary: format!(
                "Synthesized {} bytes WAV via {} ({}, {})",
                wav_bytes.len(),
                chosen.name,
                chosen.language,
                chosen.engine
            ),
            ..Default::default()
        },
    );

    Ok(TtsAudioResult {
        wav_bytes,
        voice_name: chosen.name.clone(),
        language: chosen.language.clone(),
        engine: chosen.engine.clone(),
        truncated,
    })
}

#[tauri::command]
pub fn voice_cancel_tts(state: State<VoiceState>) {
    state.cancel_current();
}

#[tauri::command]
pub fn voice_list_stt_models(state: State<VoiceState>) -> Result<SttModelsStatus, String> {
    let models_dir = state.models_dir()?;
    let cli = locate_whisper_cli(&models_dir);
    let models = STT_MODEL_CATALOG
        .iter()
        .map(|spec| {
            let path = models_dir.join(spec.filename);
            let meta = std::fs::metadata(&path).ok();
            let installed = meta.as_ref().map(|m| m.is_file()).unwrap_or(false);
            let size_on_disk = meta.map(|m| m.len()).unwrap_or(0);
            SttModelInfo {
                id: spec.id.to_string(),
                name: spec.name.to_string(),
                filename: spec.filename.to_string(),
                size_bytes: spec.size_bytes,
                sha256: spec.sha256.to_string(),
                languages: spec.languages.to_string(),
                recommended_for_tamil: spec.recommended_for_tamil,
                notes: spec.notes.to_string(),
                installed,
                size_on_disk,
            }
        })
        .collect();

    Ok(SttModelsStatus {
        models,
        whisper_cli_available: cli.is_some(),
        whisper_cli_path: cli.map(|p| p.to_string_lossy().to_string()),
        models_dir: models_dir.to_string_lossy().to_string(),
    })
}

#[tauri::command]
pub async fn voice_download_stt_model(
    app: AppHandle,
    state: State<'_, VoiceState>,
    db: State<'_, MemoryDb>,
    model_id: String,
) -> Result<SttModelInfo, String> {
    let spec = find_model_spec(&model_id)?;
    let models_dir = state.models_dir()?;
    std::fs::create_dir_all(&models_dir)
        .map_err(|err| format!("Failed to create voice models folder: {err}"))?;

    let final_path = models_dir.join(spec.filename);
    let part_path = models_dir.join(format!("{}.part", spec.filename));
    let cancel = state.begin_download(spec.id)?;
    let _guard = DownloadGuard {
        state: &state,
        model_id: spec.id.to_string(),
    };

    let started = Instant::now();
    let max_bytes = spec.size_bytes.saturating_add(DOWNLOAD_EXTRA_CAP_BYTES);

    let response = tokio::select! {
        _ = cancel.notified() => {
            let _ = std::fs::remove_file(&part_path);
            return Err("Model download cancelled.".to_string());
        }
        res = shared_http_client().get(spec.url).send() => res,
    }
    .map_err(|err| {
        log_event(
            &db,
            AuditEventInput {
                category: "network".to_string(),
                event_type: "voice.model_download".to_string(),
                actor: "user_direct".to_string(),
                status: "error".to_string(),
                destination_host: Some("huggingface.co".to_string()),
                summary: format!("Failed to start {} download", spec.filename),
                error_code: Some("DOWNLOAD_START_FAILED".to_string()),
                ..Default::default()
            },
        );
        format!("Failed to start download for {}: {err}", spec.filename)
    })?;

    if !response.status().is_success() {
        let code = response.status().as_u16();
        log_event(
            &db,
            AuditEventInput {
                category: "network".to_string(),
                event_type: "voice.model_download".to_string(),
                actor: "user_direct".to_string(),
                status: "error".to_string(),
                destination_host: Some("huggingface.co".to_string()),
                summary: format!("{} download returned HTTP {code}", spec.filename),
                error_code: Some(format!("HTTP_{code}")),
                ..Default::default()
            },
        );
        return Err(format!(
            "Download server returned HTTP {code} for {}.",
            spec.filename
        ));
    }

    let total_bytes = response.content_length().unwrap_or(spec.size_bytes);
    let mut part_file = std::fs::File::create(&part_path)
        .map_err(|err| format!("Failed to create temporary model file: {err}"))?;
    let mut stream = response.bytes_stream();
    let mut downloaded: u64 = 0;
    let mut last_emit = Instant::now();

    loop {
        let next = tokio::select! {
            _ = cancel.notified() => {
                drop(part_file);
                let _ = std::fs::remove_file(&part_path);
                log_event(
                    &db,
                    AuditEventInput {
                        category: "network".to_string(),
                        event_type: "voice.model_download".to_string(),
                        actor: "user_direct".to_string(),
                        status: "cancelled".to_string(),
                        destination_host: Some("huggingface.co".to_string()),
                        bytes_received: Some(downloaded as i64),
                        summary: format!("Cancelled {} download", spec.filename),
                        ..Default::default()
                    },
                );
                return Err("Model download cancelled.".to_string());
            }
            chunk = stream.next() => chunk,
        };

        let Some(chunk_res) = next else {
            break;
        };
        let chunk = match chunk_res {
            Ok(c) => c,
            Err(err) => {
                drop(part_file);
                let _ = std::fs::remove_file(&part_path);
                return Err(format!("Download interrupted for {}: {err}", spec.filename));
            }
        };

        downloaded = downloaded.saturating_add(chunk.len() as u64);
        if downloaded > max_bytes {
            drop(part_file);
            let _ = std::fs::remove_file(&part_path);
            return Err("Downloaded file exceeded expected model size limit.".to_string());
        }

        if let Err(err) = part_file.write_all(&chunk) {
            drop(part_file);
            let _ = std::fs::remove_file(&part_path);
            return Err(format!("Failed writing model data to disk: {err}"));
        }

        if last_emit.elapsed() >= Duration::from_millis(120) || downloaded == total_bytes {
            let percent = if total_bytes > 0 {
                ((downloaded as f64 / total_bytes as f64) * 100.0).clamp(0.0, 99.0) as u8
            } else {
                0
            };
            let _ = app.emit(
                DOWNLOAD_PROGRESS_EVENT,
                DownloadProgressPayload {
                    model_id: spec.id.to_string(),
                    downloaded_bytes: downloaded,
                    total_bytes,
                    percent,
                },
            );
            last_emit = Instant::now();
        }
    }

    part_file
        .flush()
        .map_err(|err| format!("Failed flushing model file: {err}"))?;
    drop(part_file);

    let verified_bytes = match verify_and_commit_part_file(&part_path, &final_path, spec.sha256) {
        Ok(b) => b,
        Err(err) => {
            log_event(
                &db,
                AuditEventInput {
                    category: "network".to_string(),
                    event_type: "voice.model_download".to_string(),
                    actor: "user_direct".to_string(),
                    status: "error".to_string(),
                    destination_host: Some("huggingface.co".to_string()),
                    bytes_received: Some(downloaded as i64),
                    summary: format!("Checksum verification failed for {}", spec.filename),
                    error_code: Some("SHA256_MISMATCH".to_string()),
                    ..Default::default()
                },
            );
            return Err(err);
        }
    };

    let _ = app.emit(
        DOWNLOAD_PROGRESS_EVENT,
        DownloadProgressPayload {
            model_id: spec.id.to_string(),
            downloaded_bytes: verified_bytes,
            total_bytes: verified_bytes,
            percent: 100,
        },
    );

    log_event(
        &db,
        AuditEventInput {
            category: "network".to_string(),
            event_type: "voice.model_download".to_string(),
            actor: "user_direct".to_string(),
            status: "success".to_string(),
            destination_host: Some("huggingface.co".to_string()),
            bytes_received: Some(verified_bytes as i64),
            duration_ms: Some(started.elapsed().as_millis() as i64),
            summary: format!("Downloaded & SHA-256 verified {}", spec.filename),
            ..Default::default()
        },
    );

    Ok(SttModelInfo {
        id: spec.id.to_string(),
        name: spec.name.to_string(),
        filename: spec.filename.to_string(),
        size_bytes: spec.size_bytes,
        sha256: spec.sha256.to_string(),
        languages: spec.languages.to_string(),
        recommended_for_tamil: spec.recommended_for_tamil,
        notes: spec.notes.to_string(),
        installed: true,
        size_on_disk: verified_bytes,
    })
}

#[tauri::command]
pub fn voice_cancel_model_download(state: State<VoiceState>, model_id: String) {
    state.cancel_download(&model_id);
}

#[tauri::command]
pub fn voice_delete_stt_model(
    state: State<VoiceState>,
    db: State<MemoryDb>,
    model_id: String,
) -> Result<(), String> {
    let spec = find_model_spec(&model_id)?;
    state.cancel_download(spec.id);
    let models_dir = state.models_dir()?;
    let final_path = models_dir.join(spec.filename);
    let part_path = models_dir.join(format!("{}.part", spec.filename));

    if part_path.exists() {
        let _ = std::fs::remove_file(&part_path);
    }
    if final_path.exists() {
        std::fs::remove_file(&final_path)
            .map_err(|err| format!("Failed to delete {}: {err}", spec.filename))?;
    }

    log_event(
        &db,
        AuditEventInput {
            category: "system".to_string(),
            event_type: "voice.model_deleted".to_string(),
            actor: "user_direct".to_string(),
            status: "success".to_string(),
            summary: format!("Deleted offline STT model {}", spec.filename),
            ..Default::default()
        },
    );

    Ok(())
}

#[tauri::command]
pub async fn voice_transcribe_wav(
    state: State<'_, VoiceState>,
    db: State<'_, MemoryDb>,
    wav_bytes: Vec<u8>,
    model_id: String,
    language: String,
) -> Result<SttTranscriptionResult, String> {
    validate_wav_bytes(&wav_bytes)?;
    let lang = normalize_stt_language(&language)?;
    let spec = find_model_spec(&model_id)?;
    let models_dir = state.models_dir()?;

    let model_path = models_dir.join(spec.filename);
    if !model_path.is_file() {
        return Err(format!(
            "Offline speech model '{}' is not downloaded yet. Open Settings → Voice to download it.",
            spec.name
        ));
    }

    let Some(cli_path) = locate_whisper_cli(&models_dir) else {
        let bin_dir = models_dir.join("bin");
        return Err(format!(
            "whisper-cli binary not found. Place whisper-cli.exe (MIT-licensed whisper.cpp) in {} or add it to PATH.",
            bin_dir.to_string_lossy()
        ));
    };

    let temp_wav = std::env::temp_dir().join(format!(
        "studio_ai_stt_{}_{}.wav",
        std::process::id(),
        SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_millis())
            .unwrap_or(0)
    ));
    std::fs::write(&temp_wav, &wav_bytes)
        .map_err(|err| format!("Failed to write temporary audio file: {err}"))?;
    let _temp_guard = TempFileGuard(temp_wav.clone());

    let cancel = state.begin_stt();
    let started = Instant::now();

    let mut child = Command::new(&cli_path)
        .arg("--model")
        .arg(&model_path)
        .arg("--language")
        .arg(lang)
        .arg("--file")
        .arg(&temp_wav)
        .arg("--no-timestamps")
        .arg("--no-prints")
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .kill_on_drop(true)
        .spawn()
        .map_err(|err| format!("Failed to start whisper-cli: {err}"))?;

    let mut stdout_pipe = child.stdout.take();
    let mut stderr_pipe = child.stderr.take();
    let stdout_task = tokio::spawn(async move {
        let mut buf = Vec::new();
        if let Some(mut pipe) = stdout_pipe.take() {
            use tokio::io::AsyncReadExt;
            let _ = pipe.read_to_end(&mut buf).await;
        }
        buf
    });
    let stderr_task = tokio::spawn(async move {
        let mut buf = Vec::new();
        if let Some(mut pipe) = stderr_pipe.take() {
            use tokio::io::AsyncReadExt;
            let _ = pipe.read_to_end(&mut buf).await;
        }
        buf
    });

    let wait_res = tokio::select! {
        _ = cancel.notified() => {
            let _ = child.kill().await;
            stdout_task.abort();
            stderr_task.abort();
            log_event(
                &db,
                AuditEventInput {
                    category: "system".to_string(),
                    event_type: "voice.stt".to_string(),
                    actor: "user_direct".to_string(),
                    status: "cancelled".to_string(),
                    bytes_sent: Some(wav_bytes.len() as i64),
                    duration_ms: Some(started.elapsed().as_millis() as i64),
                    summary: format!("Cancelled offline STT ({}, lang={lang})", spec.id),
                    ..Default::default()
                },
            );
            return Err("Transcription cancelled.".to_string());
        }
        res = tokio::time::timeout(Duration::from_secs(120), child.wait()) => res,
    };

    let status = match wait_res {
        Ok(Ok(s)) => s,
        Ok(Err(err)) => {
            stdout_task.abort();
            stderr_task.abort();
            return Err(format!("whisper-cli process error: {err}"));
        }
        Err(_) => {
            let _ = child.kill().await;
            stdout_task.abort();
            stderr_task.abort();
            log_event(
                &db,
                AuditEventInput {
                    category: "system".to_string(),
                    event_type: "voice.stt".to_string(),
                    actor: "user_direct".to_string(),
                    status: "error".to_string(),
                    bytes_sent: Some(wav_bytes.len() as i64),
                    duration_ms: Some(started.elapsed().as_millis() as i64),
                    summary: format!("Offline STT timed out ({}, lang={lang})", spec.id),
                    error_code: Some("STT_TIMEOUT".to_string()),
                    ..Default::default()
                },
            );
            return Err("Offline transcription timed out after 120 seconds.".to_string());
        }
    };

    let stdout_bytes = stdout_task.await.unwrap_or_default();
    let _stderr_bytes = stderr_task.await.unwrap_or_default();
    let duration_ms = started.elapsed().as_millis() as u64;

    if !status.success() {
        log_event(
            &db,
            AuditEventInput {
                category: "system".to_string(),
                event_type: "voice.stt".to_string(),
                actor: "user_direct".to_string(),
                status: "error".to_string(),
                bytes_sent: Some(wav_bytes.len() as i64),
                duration_ms: Some(duration_ms as i64),
                summary: format!("Offline STT failed ({}, lang={lang})", spec.id),
                error_code: Some("STT_EXIT_ERROR".to_string()),
                ..Default::default()
            },
        );
        return Err("whisper-cli exited with an error while transcribing audio.".to_string());
    }

    let text = String::from_utf8_lossy(&stdout_bytes).trim().to_string();

    // Never log audio bytes or raw transcript text.
    log_event(
        &db,
        AuditEventInput {
            category: "system".to_string(),
            event_type: "voice.stt".to_string(),
            actor: "user_direct".to_string(),
            status: "success".to_string(),
            bytes_sent: Some(wav_bytes.len() as i64),
            duration_ms: Some(duration_ms as i64),
            summary: format!(
                "Transcribed {} bytes WAV locally ({}, lang={lang})",
                wav_bytes.len(),
                spec.id
            ),
            ..Default::default()
        },
    );

    Ok(SttTranscriptionResult {
        text,
        model_id: spec.id.to_string(),
        language: lang.to_string(),
        duration_ms,
    })
}

#[tauri::command]
pub fn voice_cancel_stt(state: State<VoiceState>) {
    state.cancel_stt();
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn strip_markdown_and_tamil_detection_work() {
        let md = "# Heading\n**Hello** `code`\n```rs\nfn main() {}\n```\nவணக்கம்";
        let (clean, trunc) = strip_markdown_for_speech(md);
        assert!(!trunc);
        assert!(clean.contains("Heading"));
        assert!(clean.contains("Hello"));
        assert!(clean.contains("Code block omitted."));
        assert!(!clean.contains("fn main"));
        assert!(contains_tamil_script(&clean));
        assert!(!contains_tamil_script("Hello world"));
    }

    #[test]
    fn pick_voice_reports_missing_tamil_clearly_and_selects_when_present() {
        let en_only = vec![WindowsVoiceInfo {
            id: "onecore:en".to_string(),
            name: "Microsoft David".to_string(),
            language: "en-US".to_string(),
            gender: "Male".to_string(),
            engine: "onecore".to_string(),
        }];
        let err = pick_voice(&en_only, None, true).expect_err("must report missing Tamil voice");
        assert!(err.contains("Tamil"));

        let mut with_ta = en_only.clone();
        with_ta.push(WindowsVoiceInfo {
            id: "onecore:ta".to_string(),
            name: "Microsoft Valluvar".to_string(),
            language: "ta-IN".to_string(),
            gender: "Male".to_string(),
            engine: "onecore".to_string(),
        });
        let picked = pick_voice(&with_ta, None, true).expect("must pick Tamil voice");
        assert_eq!(picked.language, "ta-IN");
    }

    #[test]
    fn stt_catalog_is_multilingual_with_valid_sha256() {
        assert!(!STT_MODEL_CATALOG.is_empty());
        assert!(STT_MODEL_CATALOG.iter().any(|m| m.recommended_for_tamil));
        for model in STT_MODEL_CATALOG {
            assert!(
                !model.filename.contains(".en."),
                "English-only model {} must not be in catalog",
                model.filename
            );
            assert_eq!(
                model.sha256.len(),
                64,
                "SHA-256 for {} must be 64 hex chars",
                model.id
            );
            assert!(model.sha256.chars().all(|c| c.is_ascii_hexdigit()));
            assert!(model.url.starts_with("https://huggingface.co/"));
            assert!(model.size_bytes > 10_000_000);
        }
    }

    #[test]
    fn stt_wav_and_language_validation_work() {
        let mut valid_wav = vec![0u8; 64];
        valid_wav[..4].copy_from_slice(b"RIFF");
        valid_wav[8..12].copy_from_slice(b"WAVE");
        assert!(validate_wav_bytes(&valid_wav).is_ok());

        let invalid = vec![0u8; 64];
        assert!(validate_wav_bytes(&invalid).is_err());

        let mut oversized = vec![0u8; MAX_STT_WAV_BYTES + 1];
        oversized[..4].copy_from_slice(b"RIFF");
        oversized[8..12].copy_from_slice(b"WAVE");
        assert!(validate_wav_bytes(&oversized).is_err());

        assert_eq!(normalize_stt_language("auto").unwrap(), "auto");
        assert_eq!(normalize_stt_language("en-IN").unwrap(), "en");
        assert_eq!(normalize_stt_language("ta-IN").unwrap(), "ta");
        assert!(normalize_stt_language("xx; rm -rf /").is_err());
    }

    #[test]
    fn verify_and_commit_cleans_part_on_sha256_mismatch_and_commits_on_match() {
        let dir = std::env::temp_dir().join(format!(
            "studio_ai_voice_test_{}_{}",
            std::process::id(),
            SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .map(|d| d.as_nanos())
                .unwrap_or(0)
        ));
        std::fs::create_dir_all(&dir).expect("create temp test dir");
        let part = dir.join("model.bin.part");
        let dest = dir.join("model.bin");

        let payload = b"studio-ai-checksum-test";
        std::fs::write(&part, payload).expect("write part file");
        let err = verify_and_commit_part_file(&part, &dest, &"0".repeat(64))
            .expect_err("mismatch must fail");
        assert!(err.contains("mismatch"));
        assert!(!part.exists(), "partial file must be removed on mismatch");
        assert!(!dest.exists(), "final file must not be created on mismatch");

        std::fs::write(&part, payload).expect("write part file again");
        let expected = bytes_to_hex(&Sha256::digest(payload));
        let committed = verify_and_commit_part_file(&part, &dest, &expected)
            .expect("matching checksum must commit");
        assert_eq!(committed, payload.len() as u64);
        assert!(!part.exists());
        assert!(dest.is_file());

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[cfg(target_os = "windows")]
    #[test]
    fn live_windows_tts_synthesizes_valid_wav() {
        let rt = tokio::runtime::Builder::new_current_thread()
            .enable_all()
            .build()
            .expect("build tokio runtime");
        let voices = rt
            .block_on(list_windows_voices_inner())
            .expect("list windows voices");
        assert!(!voices.is_empty(), "expected at least one installed Windows voice");

        let chosen = pick_voice(&voices, None, false).expect("pick default english voice");
        let cancel = Arc::new(Notify::new());
        let wav = rt
            .block_on(synthesize_wav_windows("Studio AI voice test.", chosen, &cancel))
            .expect("synthesize valid WAV");
        assert!(wav.len() > 1000, "expected non-trivial WAV audio, got {} bytes", wav.len());
        assert_eq!(&wav[..4], b"RIFF");
        assert_eq!(&wav[8..12], b"WAVE");
    }
}
