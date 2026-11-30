import type { PdfViewerHandle } from '@scholar-space/pdf-viewer';
import { PdfViewer } from '@scholar-space/pdf-viewer';
import { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import '@scholar-space/pdf-viewer/styles.css';

function App() {
  const [page, setPage] = useState(1);
  const ref = useRef<PdfViewerHandle>(null);

  useEffect(() => {
    (window as unknown as { __probe?: unknown }).__probe = {
      setPage: (n: number) => setPage(n),
      goToPage: (n: number) => ref.current?.goToPage(n),
      hasHandle: () => ref.current !== null,
    };
  }, []);

  return (
    <div style={{ height: '100vh' }}>
      <PdfViewer file="/samples/paper.pdf" initialPage={page} viewerRef={ref} />
    </div>
  );
}

const el = document.getElementById('root');
if (el) {
  createRoot(el).render(<App />);
}
