/**
 * Academic Print Service
 * Provides flawless, popup-blocker-proof document printing via an invisible iframe.
 * Isolates the target A4 sheet from dark modal containers, scrollbars, and web chrome.
 */

import { escapeOfficialHtml } from './officialReport';

export interface PrintDocumentOptions {
  title: string;
  orientation?: 'portrait' | 'landscape';
  pageMarginMm?: number;
}

/**
 * Print a complete standalone HTML string via a hidden iframe (popup-blocker proof on mobile & desktop).
 */
export function printHtmlStringAsDocument(html: string): Promise<boolean> {
  return new Promise((resolve) => {
    try {
      const iframe = document.createElement('iframe');
      iframe.style.position = 'fixed';
      iframe.style.right = '0';
      iframe.style.bottom = '0';
      iframe.style.width = '0';
      iframe.style.height = '0';
      iframe.style.border = '0';
      iframe.style.visibility = 'hidden';
      document.body.appendChild(iframe);

      const frameDoc = iframe.contentWindow?.document;
      if (!frameDoc) {
        iframe.remove();
        const win = window.open('', '_blank');
        if (win) {
          win.opener = null;
          win.document.open();
          win.document.write(html);
          win.document.close();
          win.focus();
          setTimeout(() => win.print(), 300);
          resolve(true);
        } else {
          resolve(false);
        }
        return;
      }

      frameDoc.open();
      frameDoc.write(html);
      frameDoc.close();

      let printed = false;
      const triggerPrint = () => {
        if (printed) return;
        printed = true;
        setTimeout(() => {
          try {
            iframe.contentWindow?.focus();
            iframe.contentWindow?.print();
          } catch {
            window.print();
          }
        }, 300);
      };

      if (iframe.contentWindow) {
        iframe.contentWindow.addEventListener('load', triggerPrint);
      }
      setTimeout(triggerPrint, 650);

      const cleanup = () => {
        try {
          iframe.remove();
        } catch {}
        resolve(true);
      };

      if (iframe.contentWindow) {
        iframe.contentWindow.onafterprint = cleanup;
      }
      setTimeout(cleanup, 60000);
    } catch (err) {
      console.error('printHtmlStringAsDocument failed:', err);
      resolve(false);
    }
  });
}

export function printElementAsDocument(
  container: HTMLElement | null,
  options: PrintDocumentOptions,
): Promise<boolean> {
  if (!container) {
    window.print();
    return Promise.resolve(false);
  }

  return new Promise((resolve) => {
    try {
      const orientation = options.orientation || 'portrait';
      const marginMm = options.pageMarginMm ?? (orientation === 'landscape' ? 6 : 8);

      // Create a hidden iframe
      const iframe = document.createElement('iframe');
      iframe.style.position = 'fixed';
      iframe.style.right = '0';
      iframe.style.bottom = '0';
      iframe.style.width = '0';
      iframe.style.height = '0';
      iframe.style.border = '0';
      iframe.style.visibility = 'hidden';
      document.body.appendChild(iframe);

      const frameDoc = iframe.contentWindow?.document;
      if (!frameDoc) {
        iframe.remove();
        window.print();
        resolve(false);
        return;
      }

      // Collect active stylesheets and font links, excluding in-app OMR/schedule print overrides
      const styleTags = Array.from(
        document.querySelectorAll('link[rel="stylesheet"], style'),
      )
        .filter((node) => {
          if (node.tagName === 'STYLE') {
            const text = node.textContent || '';
            if (text.includes('.omr-print-active') || text.includes('.schedule-print-sheet')) {
              return false;
            }
          }
          return true;
        })
        .map((node) => node.outerHTML)
        .join('\n');

      const fontOrigin =
        window.location?.origin && window.location.origin !== 'null'
          ? window.location.origin
          : '';

      frameDoc.open();
      frameDoc.write(`
        <!DOCTYPE html>
        <html lang="th">
        <head>
          <meta charset="UTF-8">
          <meta name="viewport" content="width=device-width, initial-scale=1.0">
          <title>${escapeOfficialHtml(options.title)}</title>
          ${styleTags}
          <style>
            @font-face { font-family: 'TH Sarabun New'; font-style: normal; font-weight: 400; font-display: swap; src: url('${fontOrigin}/fonts/THSarabun.ttf') format('truetype'); }
            @font-face { font-family: 'TH Sarabun New'; font-style: normal; font-weight: 700; font-display: swap; src: url('${fontOrigin}/fonts/THSarabun-Bold.ttf') format('truetype'); }
            @font-face { font-family: 'TH Sarabun New'; font-style: italic; font-weight: 400; font-display: swap; src: url('${fontOrigin}/fonts/THSarabun-Italic.ttf') format('truetype'); }
            @font-face { font-family: 'TH Sarabun New'; font-style: italic; font-weight: 700; font-display: swap; src: url('${fontOrigin}/fonts/THSarabun-BoldItalic.ttf') format('truetype'); }
            @page {
              size: A4 ${orientation};
              margin: ${marginMm}mm;
            }
            *, *::before, *::after {
              box-sizing: border-box;
              -webkit-print-color-adjust: exact !important;
              print-color-adjust: exact !important;
            }
            html, body {
              background: #ffffff !important;
              color: #0f172a !important;
              margin: 0 !important;
              padding: 0 !important;
              font-family: 'TH Sarabun New', 'TH SarabunPSK', 'Sarabun', 'Prompt', serif, sans-serif !important;
              width: 100% !important;
            }
            .no-print,
            button,
            .print-hidden {
              display: none !important;
            }
            .print-page-break,
            .page-break,
            [class*="print:page-break-after-always"] {
              page-break-after: always !important;
              break-after: page !important;
            }
            table {
              border-collapse: collapse !important;
              width: 100% !important;
            }
            tr {
              break-inside: avoid !important;
              page-break-inside: avoid !important;
            }
            /* Reset container widths for printing */
            .w-\\[210mm\\], .min-w-\\[210mm\\],
            .w-\\[297mm\\], .min-w-\\[297mm\\] {
              width: 100% !important;
              min-width: 0 !important;
              box-shadow: none !important;
              border: none !important;
              margin: 0 !important;
              padding: 0 !important;
            }
          </style>
        </head>
        <body>
          <div class="print-root">
            ${container.innerHTML}
          </div>
          <script>
            window.addEventListener('load', () => {
              const waitFonts = document.fonts && document.fonts.ready
                ? Promise.race([document.fonts.ready, new Promise((r) => setTimeout(r, 1500))])
                : Promise.resolve();
              waitFonts.then(() => {
                setTimeout(() => {
                  window.focus();
                  window.print();
                }, 150);
              });
            });
          </script>
        </body>
        </html>
      `);
      frameDoc.close();

      // Clean up iframe after printing is done
      const cleanup = () => {
        try {
          iframe.remove();
        } catch {}
        resolve(true);
      };

      // In case user cancels or finishes print
      if (iframe.contentWindow) {
        iframe.contentWindow.onafterprint = cleanup;
      }
      setTimeout(cleanup, 60000);
    } catch (err) {
      console.error('Print service failed, falling back to window.print:', err);
      window.print();
      resolve(false);
    }
  });
}
