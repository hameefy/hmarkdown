//! One-click PDF export with WebView2's PrintToPdf: the page is printed with its
//! print stylesheet (A4, light theme, footer with file name and page numbers).

use tauri::WebviewWindow;

#[cfg(windows)]
pub async fn print_to_pdf(window: &WebviewWindow, path: String) -> Result<(), String> {
    use std::sync::{Arc, Mutex};
    use webview2_com::Microsoft::Web::WebView2::Win32::{
        ICoreWebView2Environment6, ICoreWebView2_7, COREWEBVIEW2_PRINT_ORIENTATION_PORTRAIT,
    };
    use webview2_com::PrintToPdfCompletedHandler;
    use windows::core::{Interface, HSTRING};

    type Reply = tokio::sync::oneshot::Sender<Result<(), String>>;
    let (tx, rx) = tokio::sync::oneshot::channel::<Result<(), String>>();
    let tx: Arc<Mutex<Option<Reply>>> = Arc::new(Mutex::new(Some(tx)));
    let reply = move |tx: &Arc<Mutex<Option<Reply>>>, r: Result<(), String>| {
        if let Some(s) = tx.lock().unwrap().take() {
            let _ = s.send(r);
        }
    };

    let tx_outer = tx.clone();
    window
        .with_webview(move |webview| {
            let tx_cb = tx_outer.clone();
            let started = (|| -> windows::core::Result<()> {
                unsafe {
                    let core = webview.controller().CoreWebView2()?;
                    let core7: ICoreWebView2_7 = core.cast()?;
                    let env6: ICoreWebView2Environment6 = webview.environment().cast()?;
                    let settings = env6.CreatePrintSettings()?;
                    settings.SetOrientation(COREWEBVIEW2_PRINT_ORIENTATION_PORTRAIT)?;
                    // A4 in inches; margins match the @page rule in print.css.
                    settings.SetPageWidth(8.27)?;
                    settings.SetPageHeight(11.69)?;
                    settings.SetMarginTop(0.709)?;
                    settings.SetMarginBottom(0.787)?;
                    settings.SetMarginLeft(0.63)?;
                    settings.SetMarginRight(0.63)?;
                    settings.SetShouldPrintBackgrounds(true)?;
                    // Our own footer (file name, page numbers) comes from CSS.
                    settings.SetShouldPrintHeaderAndFooter(false)?;
                    let handler = PrintToPdfCompletedHandler::create(Box::new(move |hr, ok| {
                        let r = match (hr, ok) {
                            (Ok(()), true) => Ok(()),
                            (Ok(()), false) => Err("WebView2 could not write the PDF file".to_string()),
                            (Err(e), _) => Err(e.message().to_string()),
                        };
                        reply(&tx_cb, r);
                        Ok(())
                    }));
                    core7.PrintToPdf(&HSTRING::from(path.as_str()), &settings, &handler)?;
                }
                Ok(())
            })();
            if let Err(e) = started {
                reply(&tx_outer, Err(e.message().to_string()));
            }
        })
        .map_err(|e| e.to_string())?;

    rx.await.map_err(|_| "PDF export was interrupted".to_string())?
}

#[cfg(not(windows))]
pub async fn print_to_pdf(_window: &WebviewWindow, _path: String) -> Result<(), String> {
    Err("One-click PDF export is available on Windows. Use Print and choose \"Save as PDF\".".into())
}
