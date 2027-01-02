mod attachments;
mod audit;
mod browser;
mod memory;
mod ollama;
mod providers;
mod tools;
mod voice;

use tauri::Manager;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .manage(ollama::ActiveChats::default())
        .manage(tools::ToolsState::default())
        .manage(browser::BrowserState::default())
        .manage(attachments::AttachmentsState::default())
        .manage(voice::VoiceState::default())
        .setup(|app| {
            let data_dir = app
                .path()
                .app_data_dir()
                .map_err(|err| Box::<dyn std::error::Error>::from(err.to_string()))?;
            let db_path = data_dir.join("memory.db");
            let db = memory::MemoryDb::open(&db_path)
                .map_err(Box::<dyn std::error::Error>::from)?;
            let _ = db.with_conn(audit::prune_locked);
            let att_state = app.state::<attachments::AttachmentsState>();
            att_state.init_from_data_dir(&data_dir);
            let _ = att_state.gc_orphans_inner(&db);
            app.manage(db);
            app.state::<tools::ToolsState>().init_from_data_dir(&data_dir);
            app.state::<browser::BrowserState>().init_from_data_dir(&data_dir);
            app.state::<voice::VoiceState>().init_from_data_dir(&data_dir);
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            ollama::ollama_list_models,
            ollama::ollama_chat,
            ollama::cancel_chat,
            providers::provider_set_key,
            providers::provider_has_key,
            providers::provider_delete_key,
            providers::provider_test_connection,
            providers::provider_list_models,
            providers::detect_local_providers,
            providers::provider_chat,
            tools::pick_allowed_folder,
            tools::clear_allowed_folder,
            tools::get_allowed_folder,
            tools::list_folder_files,
            tools::read_folder_file,
            tools::issue_file_approval_token,
            tools::write_folder_file,
            tools::delete_folder_file,
            tools::set_search_api_key,
            tools::has_search_api_key,
            tools::delete_search_api_key,
            tools::web_search,
            tools::check_chrome_available,
            tools::open_in_chrome,
            tools::custom_http_request,
            browser::browser_check_available,
            browser::browser_stop,
            browser::browser_open,
            browser::browser_search,
            browser::browser_read_page,
            browser::browser_list_elements,
            browser::browser_click,
            browser::browser_type,
            browser::browser_select,
            browser::browser_scroll,
            browser::browser_back,
            browser::browser_switch_tab,
            browser::browser_extract_data,
            browser::browser_submit,
            browser::browser_download,
            browser::browser_close,
            browser::browser_list_cookies,
            browser::browser_delete_cookie,
            browser::browser_clear_cookies,
            audit::audit_list,
            audit::audit_security_summary,
            audit::audit_set_retention,
            audit::audit_export,
            audit::audit_clear,
            audit::audit_record_ui_decision,
            attachments::attachment_pick_and_stage,
            attachments::attachment_stage_bytes,
            attachments::attachment_remove_staged,
            attachments::attachment_list_staged,
            attachments::attachment_gc_orphans,
            attachments::attachment_storage_stats,
            attachments::attachment_commit_to_message,
            attachments::attachment_list_for_message,
            voice::voice_list_windows_voices,
            voice::voice_synthesize_windows,
            voice::voice_cancel_tts,
            voice::voice_list_stt_models,
            voice::voice_download_stt_model,
            voice::voice_cancel_model_download,
            voice::voice_delete_stt_model,
            voice::voice_transcribe_wav,
            voice::voice_cancel_stt,
            memory::memory_list,
            memory::memory_save,
            memory::memory_update,
            memory::memory_delete,
            memory::memory_clear,
            memory::memory_search,
            memory::chat_list_threads,
            memory::chat_create_thread,
            memory::chat_rename_thread,
            memory::chat_delete_thread,
            memory::chat_get_messages,
            memory::chat_upsert_message,
            memory::chat_clear_thread,
            memory::chat_migrate_legacy,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
