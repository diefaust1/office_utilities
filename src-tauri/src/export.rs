use std::{
    fs::{self, OpenOptions},
    io::{self, Write},
    path::Path,
};
use tauri::ipc::{InvokeBody, Request};

fn write_new(path: &Path, bytes: &[u8]) -> io::Result<()> {
    let mut file = OpenOptions::new().create_new(true).write(true).open(path)?;
    let result = file.write_all(bytes).and_then(|_| file.sync_all());
    drop(file);
    if result.is_err() {
        let _ = fs::remove_file(path);
    }
    result
}

#[tauri::command]
pub async fn save_export(request: Request<'_>) -> Result<bool, String> {
    let InvokeBody::Raw(data) = request.body() else {
        return Err("Missing export data.".into());
    };
    let (ext, name) = if data.starts_with(b"%PDF-") {
        ("pdf", "workspace.pdf")
    } else if data.starts_with(b"PK\x03\x04") {
        ("zip", "pages.zip")
    } else {
        return Err("Invalid export data.".into());
    };
    save_as(data, ext, name).await
}

#[tauri::command]
pub async fn save_transcript(text: String, format: String) -> Result<bool, String> {
    if text.trim().is_empty() {
        return Err("The transcript is empty.".into());
    }
    match format.as_str() {
        "txt" => save_as(text.as_bytes(), "txt", "dictation.txt").await,
        "md" => save_as(text.as_bytes(), "md", "dictation.md").await,
        _ => Err("Choose TXT or Markdown.".into()),
    }
}

async fn save_as(data: &[u8], ext: &str, name: &str) -> Result<bool, String> {
    let dest = rfd::AsyncFileDialog::new()
        .set_title("Export to a new file")
        .set_file_name(name)
        .add_filter(ext, &[ext])
        .save_file()
        .await;
    let Some(file) = dest else { return Ok(false) };
    let mut path = file.path().to_owned();
    if path.extension().is_none() {
        path.set_extension(ext);
    }
    if !path
        .extension()
        .is_some_and(|s| s.eq_ignore_ascii_case(ext))
    {
        return Err(format!("Choose a new .{ext} filename."));
    }
    write_new(&path, data).map_err(|e| {
        if e.kind() == io::ErrorKind::AlreadyExists {
            "File already exists. Export again with a new name."
        } else {
            "Could not write this file. Check available space and folder permissions."
        }
    })?;
    Ok(true)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn existing_files_are_never_replaced() {
        let path = std::env::temp_dir().join(format!(
            "office-{}-{:?}.pdf",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        write_new(&path, b"original").unwrap();
        assert_eq!(
            write_new(&path, b"replacement").unwrap_err().kind(),
            io::ErrorKind::AlreadyExists
        );
        assert_eq!(fs::read(&path).unwrap(), b"original");
        fs::remove_file(path).unwrap();
    }
}
