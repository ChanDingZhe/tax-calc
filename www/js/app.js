document.addEventListener('DOMContentLoaded', () => {
  try {
    Saf.init();
    Common.init();
    Tax.init();
    Scanner.init();
    PdfModule.init();
    TransferModule.init(); // 初始化互传模块
  } catch (err) {
    console.error('模块初始化失败:', err);
  }
});