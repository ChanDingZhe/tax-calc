document.addEventListener('DOMContentLoaded', () => {
  try {
    Saf.init();
    Common.init();
    Tax.init();
    Scanner.init();
    PdfModule.init();
  } catch (err) {
    console.error('模块初始化失败:', err);
  }
});