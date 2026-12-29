/** O que o visualizador do PDF.js precisa para pôr o texto e os links em cima da página desenhada. */
export const PDF_CSS = `
:host { position: relative; display: block; }
:host([hidden]) { display: none; }
.container { position: absolute; inset: 0; overflow: auto; outline: 0; scrollbar-width: thin; }
.pdfViewer { --scale-factor: 1; padding: 10px 0 24px; }
.page {
  --user-unit: 1; --total-scale-factor: calc(var(--scale-factor) * var(--user-unit)); --scale-round-x: 1px; --scale-round-y: 1px;
  position: relative; direction: ltr; width: 816px; height: 1056px; margin: 14px auto; background: #fff; box-shadow: 0 1px 6px rgb(0 0 0 / 0.28);
}
.canvasWrapper { width: 100%; height: 100%; overflow: hidden; }
.canvasWrapper canvas { position: absolute; top: 0; left: 0; display: block; width: 100%; height: 100%; margin: 0; contain: content; }
.canvasWrapper canvas .structTree { contain: strict; }
.canvasWrapper canvas.detailView { image-rendering: pixelated; }
[data-main-rotation="90"] { transform: rotate(90deg) translateY(-100%); }
[data-main-rotation="180"] { transform: rotate(180deg) translate(-100%, -100%); }
[data-main-rotation="270"] { transform: rotate(270deg) translateX(-100%); }

.textLayer {
  --min-font-size: 1; --text-scale-factor: calc(var(--total-scale-factor) * var(--min-font-size)); --min-font-size-inv: calc(1 / var(--min-font-size));
  position: absolute; inset: 0; z-index: 0; overflow: clip; color-scheme: only light; line-height: 1; letter-spacing: normal; word-spacing: normal; text-align: initial; text-size-adjust: none; forced-color-adjust: none; transform-origin: 0 0; caret-color: CanvasText;
}
.textLayer :is(span, br) { position: absolute; color: transparent; white-space: pre; cursor: text; transform-origin: 0% 0%; user-select: text; }
.textLayer > :not(.markedContent), .textLayer .markedContent span:not(.markedContent) {
  --font-height: 0; --scale-x: 1; --rotate: 0deg;
  z-index: 1; font-size: calc(var(--text-scale-factor) * var(--font-height)); transform: rotate(var(--rotate)) scaleX(var(--scale-x)) scale(var(--min-font-size-inv));
}
.textLayer .markedContent { display: contents; }
.textLayer span[role="img"] { user-select: none; cursor: default; }
.textLayer .highlight { margin: -1px; padding: 1px; border-radius: 3px; background: rgb(255 200 0 / 0.42); }
.textLayer .highlight.appended { position: initial; }
.textLayer .highlight.selected { background: rgb(255 120 0 / 0.6); scroll-margin-top: 50px; }
.textLayer ::selection { background: color-mix(in srgb, AccentColor, transparent 50%); color: transparent; }
.textLayer br::selection { background: transparent; }
.textLayer .endOfContent { position: absolute; inset: 100% 0 0; z-index: 0; display: block; cursor: default; user-select: none; }
.textLayer.selecting .endOfContent { top: 0; }

.annotationLayer { position: absolute; top: 0; left: 0; pointer-events: none; transform-origin: 0 0; }
.annotationLayer section { position: absolute; box-sizing: border-box; margin: 0; text-align: initial; transform-origin: 0 0; pointer-events: none; }
.annotationLayer .linkAnnotation { pointer-events: auto; }
.annotationLayer .linkAnnotation > a { position: absolute; top: 0; left: 0; width: 100%; height: 100%; font-size: 1em; }
.annotationLayer .linkAnnotation > a:hover { background: rgb(255 255 0 / 0.2); }
.annotationLayer .popup, .annotationLayer .popupTriggerArea { display: none; }
.structTree { position: absolute; width: 0; height: 0; overflow: hidden; }
`;
