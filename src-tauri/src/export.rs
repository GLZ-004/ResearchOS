use std::{io::Write, path::Path};
use tauri_plugin_dialog::DialogExt;

// 路径只能来自原生保存窗口，不接受前端指定任意写入路径。
#[tauri::command]
pub async fn export_sample_txt(
    window: tauri::WebviewWindow,
    default_name: String,
    contents: String,
) -> Result<Option<String>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let path = window
            .dialog()
            .file()
            .set_parent(&window)
            .set_title("导出样品 TXT")
            .add_filter("文本文件", &["txt"])
            .set_file_name(default_name)
            .blocking_save_file()
            .map(|file| {
                file.into_path()
                    .map_err(|error| format!("无法读取保存位置：{error}"))
            })
            .transpose()?;
        save_txt(path.as_deref(), &contents)
    })
    .await
    .map_err(|error| format!("导出失败：{error}"))?
}

fn save_txt(path: Option<&Path>, contents: &str) -> Result<Option<String>, String> {
    let Some(path) = path else { return Ok(None) };
    // 不自动改写用户选择的路径，避免绕过系统对已有文件的覆盖确认。
    if !path
        .extension()
        .is_some_and(|extension| extension.eq_ignore_ascii_case("txt"))
    {
        return Err("请将文件保存为 .txt 格式，再重新导出。".into());
    }
    let folder = path.parent().ok_or("无法读取保存文件夹")?;
    let mut temporary = tempfile::NamedTempFile::new_in(folder)
        .map_err(|error| format!("无法创建导出文件：{error}"))?;
    temporary
        .write_all(b"\xef\xbb\xbf")
        .and_then(|_| temporary.write_all(contents.as_bytes()))
        .and_then(|_| temporary.as_file().sync_all())
        .map_err(|error| format!("写入导出文件失败：{error}"))?;
    // 先完整写入同目录临时文件，再原子替换；失败时保留原文件并清理临时文件。
    temporary
        .persist(path)
        .map_err(|error| format!("保存导出文件失败：{error}"))?;
    Ok(Some(path.to_string_lossy().into_owned()))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn writes_utf8_bom_to_chosen_folder_and_filename_and_can_replace() {
        let root = tempfile::tempdir().unwrap();
        let folder = root.path().join("自由选择的文件夹");
        std::fs::create_dir(&folder).unwrap();
        let target = folder.join("自定义实验记录.txt");
        let text = "样品：Mo₂NiB₂\r\n阶段 1：烧结\r\n温度：1200 ℃\r\n";
        assert_eq!(
            save_txt(Some(&target), text).unwrap(),
            Some(target.to_string_lossy().into_owned())
        );
        assert_eq!(
            std::fs::read(&target).unwrap(),
            [b"\xef\xbb\xbf".as_slice(), text.as_bytes()].concat()
        );
        save_txt(Some(&target), "新的内容").unwrap();
        assert_eq!(
            std::fs::read_to_string(&target).unwrap(),
            "\u{feff}新的内容"
        );
        assert_eq!(std::fs::read_dir(&folder).unwrap().count(), 1);
    }

    #[test]
    fn cancel_writes_nothing_and_invalid_extension_preserves_existing_file() {
        let root = tempfile::tempdir().unwrap();
        assert_eq!(save_txt(None, "取消").unwrap(), None);
        let target = root.path().join("researchos.db");
        std::fs::write(&target, b"original").unwrap();
        assert!(save_txt(Some(&target), "覆盖")
            .unwrap_err()
            .contains(".txt"));
        assert_eq!(std::fs::read(&target).unwrap(), b"original");
        assert_eq!(std::fs::read_dir(root.path()).unwrap().count(), 1);
    }

    #[test]
    fn missing_folder_and_failed_replace_report_errors_and_clean_temporary_files() {
        let root = tempfile::tempdir().unwrap();
        assert!(save_txt(Some(&root.path().join("missing/file.txt")), "内容").is_err());
        let target = root.path().join("directory.txt");
        std::fs::create_dir(&target).unwrap();
        assert!(save_txt(Some(&target), "内容").is_err());
        assert!(target.is_dir());
        assert_eq!(std::fs::read_dir(root.path()).unwrap().count(), 1);
    }

    #[cfg(windows)]
    #[test]
    fn locked_existing_file_is_preserved_when_replacement_fails() {
        use std::os::windows::fs::OpenOptionsExt;
        let root = tempfile::tempdir().unwrap();
        let target = root.path().join("locked.txt");
        std::fs::write(&target, b"original").unwrap();
        let lock = std::fs::OpenOptions::new()
            .read(true)
            .share_mode(0)
            .open(&target)
            .unwrap();
        assert!(save_txt(Some(&target), "replacement")
            .unwrap_err()
            .contains("保存导出文件失败"));
        drop(lock);
        assert_eq!(std::fs::read(&target).unwrap(), b"original");
        assert_eq!(std::fs::read_dir(root.path()).unwrap().count(), 1);
    }
}
