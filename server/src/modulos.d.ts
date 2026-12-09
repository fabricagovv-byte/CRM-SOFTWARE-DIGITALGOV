declare module 'html-to-docx' {
  export default function HTMLtoDOCX(html: string, header: string | null, options?: Record<string, unknown>, footer?: string | null): Promise<Buffer | Blob>;
}
declare module 'pdfmake' {
  const pdfmake: {
    setFonts(f: Record<string, Record<string, string>>): void;
    setUrlAccessPolicy(fn: (url: string) => boolean): void;
    createPdf(doc: unknown): { getBuffer(): Promise<Buffer> };
  };
  export default pdfmake;
}
