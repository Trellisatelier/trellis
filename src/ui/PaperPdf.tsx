// Render authored papers locally. Only the page and its selectable text layer
// are mounted, never PDF scripts, links, annotations or form controls.
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { getDocument, PDFWorker, TextLayer, type PDFDocumentProxy, type PDFPageProxy } from 'pdfjs-dist';
import { pinchZoom } from './GraphZoom.tsx';
import ReaderWorker from 'pdfjs-dist/build/pdf.worker.min.mjs?worker';

type Paper = { pdf: PDFDocumentProxy; ratio: number };
type Props = {
  file: Blob; name: string; percent: number; page?: number; jump: number;
  change: (percent: number) => void;
  onFailure: () => void;
};

export default function PaperPdf({ file, name, percent, change, page, jump, onFailure }: Props) {
  const [paper, setPaper] = useState<Paper>();
  const [width, setWidth] = useState(0);
  const viewport = useRef<HTMLDivElement>(null);
  const last = useRef({ width: 0, jump: -1, page: 0 });
  useEffect(() => {
    let live = true;
    let port: Worker;
    try { port = new ReaderWorker(); } catch { onFailure(); return; }
    port.onerror = () => { if (live) onFailure(); };
    const worker = PDFWorker.create({ port });
    let loading: ReturnType<typeof getDocument> | undefined;
    void file.arrayBuffer().then(async (data) => {
      if (!live) return;
      loading = getDocument({ data, worker, useWasm: false });
      const pdf = await loading.promise;
      const first = (await pdf.getPage(1)).getViewport({ scale: 1 });
      if (live) setPaper({ pdf, ratio: first.width / first.height });
    }).catch(() => { if (live) onFailure(); });
    return () => {
      live = false;
      const close = () => { worker.destroy(); port.terminate(); };
      if (loading) void loading.destroy().then(close, close);
      else close();
    };
  }, [file, onFailure]);

  useLayoutEffect(() => {
    const box = viewport.current!;
    const measure = () => setWidth(box.clientWidth);
    const resize = new ResizeObserver(measure);
    resize.observe(box);
    measure();
    return () => resize.disconnect();
  }, []);
  const zoom = useRef(percent);
  const anchor = useRef<{ x: number; y: number } | null>(null);
  useLayoutEffect(() => { zoom.current = percent; }, [percent]);
  useEffect(() => {
    const box = viewport.current!;
    if (!navigator.maxTouchPoints) return;
    return pinchZoom(box, () => zoom.current, (next, center) => {
      const rect = box.getBoundingClientRect();
      const scale = rect.width / box.offsetWidth;
      anchor.current = { x: (center.clientX - rect.left) / scale, y: (center.clientY - rect.top) / scale };
      change(next);
    });
  }, [change]);
  const scaled = Math.round(width * percent / 100);
  useLayoutEffect(() => {
    if (!paper || !scaled) return;
    const box = viewport.current!, before = last.current;
    const target = page && Number.isInteger(page) ? Math.max(1, Math.min(page, paper.pdf.numPages)) : 1;
    if (before.jump !== jump || before.page !== target) {
      const element = box.children[target - 1] as HTMLElement;
      box.scrollTo(Math.min((scaled - width) / 2, scaled * 0.05), element.offsetTop);
    } else if (before.width && before.width !== scaled) {
      const factor = scaled / before.width;
      const { x, y } = anchor.current ?? { x: width / 2, y: box.clientHeight / 2 };
      box.scrollTop = (box.scrollTop + y) * factor - y;
      const margin = Math.max(0, (width - before.width) / 2);
      box.scrollLeft = (box.scrollLeft + x - margin) * factor - x;
    }
    anchor.current = null;
    last.current = { width: scaled, jump, page: target };
  }, [paper, scaled, width, page, jump]);

  return <div className="pdf-scroll" ref={viewport} dir="ltr" role="region" tabIndex={0} aria-label={`Pages of ${name}`}>
    {paper && scaled > 0 && Array.from({ length: paper.pdf.numPages }, (_, i) =>
      <Page key={i} paper={paper} n={i + 1} width={scaled} onFailure={onFailure} />)}
  </div>;
}

function Page({ paper, n, width, onFailure }: { paper: Paper; n: number; width: number; onFailure: () => void }) {
  const box = useRef<HTMLDivElement>(null), text = useRef<HTMLDivElement>(null), image = useRef<HTMLDivElement>(null);
  const [page, setPage] = useState<PDFPageProxy>();
  const [near, setNear] = useState(false);
  // Keep text for visited pages so a selection can span pages. Release large
  // canvases as soon as they leave the area around the viewport.
  useEffect(() => {
    const item = box.current!;
    const observer = new IntersectionObserver(([entry]) => setNear(!!entry?.isIntersecting),
      { root: item.parentElement, rootMargin: '600px 0px' });
    observer.observe(item);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    if (!near || page) return;
    let live = true;
    void paper.pdf.getPage(n).then((loaded) => { if (live) setPage(loaded); }, () => { if (live) onFailure(); });
    return () => { live = false; };
  }, [near, page, paper, n, onFailure]);
  useEffect(() => {
    if (!page) return;
    const container = text.current!;
    const layer = new TextLayer({ container, textContentSource: page.streamTextContent(), viewport: page.getViewport({ scale: 1 }) });
    let live = true;
    void layer.render().catch(() => { if (live) onFailure(); });
    return () => { live = false; layer.cancel(); container.replaceChildren(); };
  }, [page, onFailure]);

  const base = page?.getViewport({ scale: 1 });
  const ratio = base ? base.width / base.height : paper.ratio;
  const scale = base ? width / base.width : 1;
  useEffect(() => {
    if (!page || !near) return;
    const holder = image.current!, canvas = document.createElement('canvas');
    const pixels = Math.min(Math.max(devicePixelRatio, 1.5), Math.sqrt(12_000_000 * ratio) / width);
    const viewport = page.getViewport({ scale: scale * pixels });
    canvas.width = Math.ceil(viewport.width);
    canvas.height = Math.ceil(viewport.height);
    const render = page.render({ canvas, viewport });
    let live = true;
    void render.promise.then(() => { if (live) holder.replaceChildren(canvas); }, () => { if (live) onFailure(); });
    return () => { live = false; render.cancel(); };
  }, [page, near, width, scale, ratio, onFailure]);

  return <div ref={box} className="pdf-page" data-page={n} style={{ width, aspectRatio: ratio }}>
    {near && <div className="pdf-image" ref={image} aria-hidden="true" />}
    <div className="pdf-text" ref={text} style={{ '--total-scale-factor': scale } as React.CSSProperties} />
  </div>;
}
