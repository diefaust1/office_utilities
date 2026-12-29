import { useEffect, useRef, useState } from "react";
import type { Source } from "./documents";
import type { Page } from "./model";
import type { RenderTask } from "pdfjs-dist";

export function Thumbnail({
  source,
  page,
  large = false,
}: {
  source: Source;
  page: Page;
  large?: boolean;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const canvas = ref.current!;
    let task: RenderTask | undefined;
    let disposed = false;
    async function render() {
      try {
        const pdf = await source.doc.getPage(page.number);
        if (disposed) return;
        const rotation = (pdf.rotate + page.rotation) % 360;
        const view = pdf.getViewport({ scale: 1, rotation });
        const scale = (large ? 1800 : 380) / Math.max(view.width, view.height);
        const viewport = pdf.getViewport({ scale, rotation });
        canvas.width = Math.ceil(viewport.width);
        canvas.height = Math.ceil(viewport.height);
        task = pdf.render({ canvas, viewport });
        await task.promise;
      } catch {
        if (!disposed) setFailed(true);
      }
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          observer.disconnect();
          void render();
        }
      },
      { rootMargin: "200px" },
    );
    observer.observe(canvas);
    return () => {
      disposed = true;
      observer.disconnect();
      task?.cancel();
    };
  }, [source, page, large]);
  return failed ? (
    <span>Preview unavailable</span>
  ) : (
    <canvas ref={ref} className="max-w-full max-h-full shadow-sm" />
  );
}
