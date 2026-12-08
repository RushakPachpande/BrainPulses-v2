declare module 'pdfkit' {
  import { Readable } from 'node:stream';

  class PDFDocument extends Readable {
    constructor(options?: { margin?: number; size?: string });
    fontSize(size: number): this;
    text(text: string): this;
    moveDown(lines?: number): this;
    end(): void;
  }

  export default PDFDocument;
}
