/** @type {const} */
const themeColors = {
  // 深色模式采用更明亮的前景与更清晰的层级，保证正文、次级文字和描边均可识别。
  primary: { light: '#126B5A', dark: '#63D6BD' },
  background: { light: '#F7F5EF', dark: '#0B1511' },
  surface: { light: '#FFFCF5', dark: '#17251F' },
  foreground: { light: '#17231F', dark: '#F4FAF6' },
  muted: { light: '#617067', dark: '#BECBC2' },
  border: { light: '#D9D2C5', dark: '#50675B' },
  success: { light: '#126B5A', dark: '#63D6BD' },
  warning: { light: '#A86516', dark: '#F2BE6B' },
  error: { light: '#AD4137', dark: '#FF9F91' },
};

module.exports = { themeColors };
