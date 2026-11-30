document.addEventListener('DOMContentLoaded', () => {
  try {
    Saf.init();
    Common.init();
    Tax.init();
    Scanner.init(); // 这里现在加了防重绑定，即使调两次也不会出问题
    PdfModule.init();
  } catch (err) {
    console.error('模块初始化失败:', err);
  }
});