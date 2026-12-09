/// Not supported outside Windows yet.
pub fn copy_files(_paths: &[String]) -> Result<(), String> {
    Err("Copying files to the clipboard only works on Windows for now.".into())
}
