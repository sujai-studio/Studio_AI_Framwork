use serde::{Deserialize, Serialize};
use std::process::Stdio;
use std::sync::{Arc, Mutex};
use tauri::State;
use tokio::io::AsyncWriteExt;
use tokio::process::Command;
use tokio::sync::Notify;

use crate::audit::{log_event, AuditEventInput};
use crate::memory::MemoryDb;

const MAX_TTS_CHARS: usize = 4_000;
const TAMIL_MISSING_MESSAGE: &str = "No Windows Tamil voice is installed on this PC. Install Tamil Speech in Windows Settings → Time & language → Speech to enable Tamil read-aloud.";

pub struct VoiceState {
    cancel_notify: Mutex<Option<Arc<Notify>>>,
}

impl Default for VoiceState {
    fn default() -> Self {
        Self {
            cancel_notify: Mutex::new(None),
        }
    }
}

impl VoiceState {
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
