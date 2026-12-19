/* oxlint-disable shadcn/no-unknown-classes -- personal fork UI avoids touching upstream locale catalogs; mission surface classes live in local stylesheets */
import { lazy, Suspense, useEffect, useState } from "react";

import { DelimitedTablePreview } from "../../../components/files/DelimitedTablePreview";
import { OfficeFilePreview } from "../../../components/files/OfficeFilePreview";
import { extensionOf, TEXT } from "../artifacts/TilePicture";

const PdfViewer = lazy(() => import("../../../components/files/PdfViewer"));
const MAX_TABLE_TEXT = 2_000_000;

export function canShowDocument(url: string): boolean {
  const extension = extensionOf(url);
  return /^(?:pdf|docx|xlsx|pptx|csv|tsv)$/.test(extension) || TEXT.has(extension);
}

function TextFile({ url, name }: { readonly url: string; readonly name: string }) {
  const [text, setText] = useState("");
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- reads the file from the host
  useEffect(() => {
    const controller = new AbortController();
    void fetch(url, { signal: controller.signal })
      .then((response) => (response.ok ? response.text() : ""))
      .then(setText)
      .catch(() => undefined);
    return () => controller.abort();
  }, [url]);
  if (text === "") return null;
  if (TEXT.has(extensionOf(url)))
    return <pre className="mission-review-text">{text.slice(0, MAX_TABLE_TEXT)}</pre>;
  return (
    <DelimitedTablePreview
      name={name}
      text={text.slice(0, MAX_TABLE_TEXT)}
      truncated={text.length > MAX_TABLE_TEXT}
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
