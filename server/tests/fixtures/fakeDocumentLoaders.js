// Stand-ins for the PDF (pdf.js) and DOCX (mammoth) readers, so tests control
// exactly what each reader returns without real binary files.

// pages: one array of text items per page. An item: { str, x, y, size }.
export function fakePdfjs(pages, { openError } = {}) {
  return async () => ({
    getDocument() {
      if (openError) return { promise: Promise.reject(openError) };
      return {
        promise: Promise.resolve({
          numPages: pages.length,
          async getPage(number) {
            return {
              async getTextContent() {
                return {
                  items: pages[number - 1].map(({ str, x = 72, y, size = 11 }) => ({
                    str, transform: [size, 0, 0, size, x, y], height: size,
                  })),
                };
              },
              cleanup() {},
            };
          },
          async destroy() {},
        }),
      };
    },
  });
}

export function fakeMammoth(html, { error } = {}) {
  return async () => ({
    images: { imgElement: (fn) => fn },
    async convertToHtml() {
      if (error) throw error;
      return { value: html, messages: [] };
    },
  });
}

export const notInstalled = async () => {
  throw new Error("Cannot find package 'x'");
};
