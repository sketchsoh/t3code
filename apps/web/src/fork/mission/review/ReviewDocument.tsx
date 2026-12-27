/* oxlint-disable shadcn/no-unknown-classes -- personal fork UI avoids touching upstream locale catalogs; mission surface classes live in local stylesheets */
import { lazy, Suspense, useEffect, useState } from "react";

import { LargeTextPreview } from "../../../components/files/LargeTextPreview";
import { OfficeFilePreview } from "../../../components/files/OfficeFilePreview";
import { extensionOf, TEXT } from "../artifacts/TilePicture";

const PdfViewer = lazy(() => import("../../../components/files/PdfViewer"));
const MAX_TABLE_TEXT = 2_000_000;

export function canShowDocument(url: string): boolean {
  const extension = extensionOf(url);
  return /^(?:pdf|docx|xlsx|pptx|csv|tsv)$/.test(extension) || TEXT.has(extension);
}

function TextFile({ url, name }: { readonly url: string; readonly name: string }) {
  const [content, setContent] = useState<{
    readonly text: string;
    readonly truncated: boolean;
  } | null>(null);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- reads the file from the host
  useEffect(() => {
    const controller = new AbortController();
    void fetch(url, { signal: controller.signal })
      .then((response) => (response.ok ? response.text() : ""))
      .then((raw) => {
        if (raw === "") {
          setContent(null);
          return;
        }
        setContent({
          text: raw.slice(0, MAX_TABLE_TEXT),
          truncated: raw.length > MAX_TABLE_TEXT,
        });
      })
      .catch(() => undefined);
    return () => controller.abort();
  }, [url]);
  if (content === null) return null;
  if (TEXT.has(extensionOf(url))) return <pre className="mission-review-text">{content.text}</pre>;
  return (
    <LargeTextPreview
      key={name}
      name={name}
      text={content.text}
      truncated={content.truncated}
      delimiter={extensionOf(url) === "tsv" ? "\t" : ","}
    />
  );
}

/** T3 Code's own viewers, so a document reads the same here as in a thread. */
export function ReviewDocument({ url, name }: { readonly url: string; readonly name: string }) {
  const extension = extensionOf(url);
  if (extension === "pdf")
    return (
      <Suspense fallback={null}>
        <PdfViewer src={url} title={name} />
      </Suspense>
    );
  if (extension === "docx" || extension === "xlsx" || extension === "pptx")
    return <OfficeFilePreview src={url} name={name} kind={extension} />;
  return <TextFile url={url} name={name} />;
}
