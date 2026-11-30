import { localStore } from './app-storage.js';
export const DEFAULT_APPEARANCE = Object.freeze({ theme: 'green', buttonStyle: 'normal', opacity: 25, glassOpacity: 55, backgroundMode: 'theme', solidColor: '#f6f7f2', buttonHue: null, textHue: null });
export function validAppearance(value) {
  return Boolean(value && ['white', 'black', 'green', 'blue'].includes(value.theme) && ['normal', 'glass'].includes(value.buttonStyle) && Number.isInteger(value.opacity) && value.opacity >= 0 && value.opacity <= 100 && (value.glassOpacity === undefined || Number.isInteger(value.glassOpacity) && value.glassOpacity >= 0 && value.glassOpacity <= 100) && (value.backgroundMode === undefined || ['theme', 'solid', 'image'].includes(value.backgroundMode)) && (value.solidColor === undefined || /^#[0-9a-fA-F]{6}$/.test(value.solidColor)) && [value.buttonHue,value.textHue].every(hue => hue === undefined || hue === null || Number.isInteger(hue) && hue >= 0 && hue <= 360));
}
const themeHue = { white: 215, black: 215, green: 96, blue: 211 };
export function solidInk(color) {
  if (!/^#[0-9a-fA-F]{6}$/.test(color)) throw new Error('Invalid solid color');
  const values = [1, 3, 5].map(index => parseInt(color.slice(index, index + 2), 16) / 255).map(value => value <= .04045 ? value / 12.92 : ((value + .055) / 1.055) ** 2.4);
  return .2126 * values[0] + .7152 * values[1] + .0722 * values[2] > .179 ? '#263128' : '#f4f7f2';
}
export function imageDimensions(width, height, maximum = 2400) {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0 || width * height > 80000000) throw new Error('图片尺寸无效或过大，请选择小于 8000 万像素的图片。');
  const ratio = Math.min(1, maximum / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * ratio)), height: Math.max(1, Math.round(height * ratio)) };
}
export async function prepareBackground(file) {
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) throw new Error('请选择 JPG、PNG 或 WebP 图片。');
  if (file.size > 12 * 1024 * 1024) throw new Error('图片超过 12 MB，请缩小后重试。');
  const image = await createImageBitmap(file).catch(() => { throw new Error('图片无法读取，请尝试其他图片。'); });
  try {
    const size = imageDimensions(image.width, image.height);
    const canvas = document.createElement('canvas'); canvas.width = size.width; canvas.height = size.height;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('浏览器不支持图片处理，请升级浏览器后重试。');
    context.drawImage(image, 0, 0, size.width, size.height);
    const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/webp', .85));
    if (!blob) throw new Error('图片处理失败，请尝试其他图片。');
    return blob;
  } finally { image.close(); }
}
function backgroundStore(operation, value) {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('daily-bites.appearance', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('images');
    request.onerror = () => reject(new Error('无法打开图片存储'));
    request.onblocked = () => reject(new Error('图片存储被其他页面占用'));
    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => db.close();
      let result;
      try {
        const transaction = db.transaction('images', operation === 'get' ? 'readonly' : 'readwrite');
        const store = transaction.objectStore('images');
        const action = operation === 'get' ? store.get('background') : operation === 'put' ? store.put(value, 'background') : store.delete('background');
        action.onsuccess = () => { result = action.result; };
        transaction.oncomplete = () => { db.close(); resolve(result); };
        transaction.onabort = transaction.onerror = () => { db.close(); reject(new Error('图片保存失败')); };
      } catch (error) { db.close(); reject(error); }
    };
  });
}
export function setupAppearance({ $, toast }) {
  const key = 'daily-bites.appearance.v1';
  let settings = { ...DEFAULT_APPEARANCE };
  let backgroundUrl;
  let busy = true;
  let settingsReadable = true;
  let legacyImageSetting = false;
  try {
    const saved = JSON.parse(localStore.getItem(key) ?? 'null');
    if (saved !== null) { if (!validAppearance(saved)) throw new Error('Invalid settings'); legacyImageSetting = saved.backgroundMode === undefined; settings = { ...DEFAULT_APPEARANCE, ...saved }; }
    else legacyImageSetting = true;
  } catch { settingsReadable = false; }
  function apply() {
    $('#appearance-status').textContent = settingsReadable ? '即时预览并自动保存，仅对当前浏览器生效。' : '外观设置读取失败，已临时使用默认样式。可恢复默认外观，不影响其他数据。';
    document.documentElement.dataset.theme = settings.theme;
    document.documentElement.dataset.buttonStyle = settings.buttonStyle;
    document.documentElement.dataset.backgroundMode = settings.backgroundMode;
    document.documentElement.dataset.customButtonColor = String(settings.buttonHue !== null);
    if (settings.backgroundMode === 'solid') document.documentElement.style.setProperty('--page', settings.solidColor);
    else document.documentElement.style.removeProperty('--page');
    document.documentElement.style.setProperty('--background-opacity', String(settings.backgroundMode === 'image' ? 1 - settings.opacity / 100 : 1));
    const darkSolid = solidInk(settings.solidColor) === '#f4f7f2';
    document.documentElement.style.setProperty('--page-ink', settings.textHue === null ? solidInk(settings.solidColor) : `hsl(${settings.textHue} 42% ${darkSolid ? '88%' : '21%'})`);
    document.documentElement.style.setProperty('--button-hue', String(settings.buttonHue ?? themeHue[settings.theme]));
    document.documentElement.style.setProperty('--text-hue', String(settings.textHue ?? themeHue[settings.theme]));
    if (settings.textHue === null) {
      for (const name of ['--ink','--secondary','--muted']) document.documentElement.style.removeProperty(name);
    } else {
      const dark = settings.theme === 'black';
      document.documentElement.style.setProperty('--ink', `hsl(${settings.textHue} 42% ${dark ? '88%' : '21%'})`);
      document.documentElement.style.setProperty('--secondary', `hsl(${settings.textHue} 32% ${dark ? '79%' : '27%'})`);
      document.documentElement.style.setProperty('--muted', `hsl(${settings.textHue} 25% ${dark ? '73%' : '32%'})`);
    }
    if (settings.buttonHue === null) {
      document.documentElement.style.removeProperty('--primary');
      document.documentElement.style.removeProperty('--on-primary');
    } else {
      document.documentElement.style.setProperty('--primary', `hsl(${settings.buttonHue} 48% ${settings.theme === 'black' ? '72%' : '30%'})`);
      document.documentElement.style.setProperty('--on-primary', settings.theme === 'black' ? '#142033' : '#ffffff');
    }
    $('#page-background').style.backgroundColor = settings.backgroundMode === 'solid' ? settings.solidColor : '';
    $('#page-background').style.backgroundImage = settings.backgroundMode === 'image' && backgroundUrl ? `url("${backgroundUrl}")` : '';
    document.querySelector('meta[name="theme-color"]').content = settings.backgroundMode === 'solid' ? settings.solidColor : { white: '#f5f6f8', black: '#14181f', green: '#f6f7f2', blue: '#eff5fc' }[settings.theme];
    for (const input of document.querySelectorAll('#appearance-dialog input[type=radio]')) input.checked = settings[input.name] === input.value;
    document.documentElement.style.setProperty('--glass-fill', (100-settings.glassOpacity)+'%');
    $('#glass-opacity').value = settings.glassOpacity;
    $('#glass-opacity-value').value = settings.glassOpacity+'%';
    $('#glass-opacity').disabled = settings.buttonStyle !== 'glass';
    $('#button-hue').value = settings.buttonHue ?? themeHue[settings.theme];
    $('#button-hue-value').value = settings.buttonHue === null ? '跟随主题' : `${settings.buttonHue}°`;
    $('#text-hue').value = settings.textHue ?? themeHue[settings.theme];
    $('#text-hue-value').value = settings.textHue === null ? '跟随主题' : `${settings.textHue}°`;
    $('#solid-color').value = settings.solidColor;
    $('#solid-color').disabled = settings.backgroundMode !== 'solid';
    $('#background-opacity').value = settings.opacity;
    $('#opacity-value').value = `${settings.opacity}%`;
    $('#background-opacity').disabled = settings.backgroundMode !== 'image' || !backgroundUrl;
    $('#remove-background').disabled = busy || !backgroundUrl;
    $('#background-upload').disabled = busy;
    $('#background-preview').style.backgroundImage = settings.backgroundMode === 'image' && backgroundUrl ? `url("${backgroundUrl}")` : '';
    $('#background-preview').style.backgroundColor = settings.backgroundMode === 'solid' ? settings.solidColor : '';
    $('#background-preview').classList.toggle('has-image', settings.backgroundMode === 'image' && Boolean(backgroundUrl));
  }
  function change(next) {
    if (!settingsReadable) { toast('外观设置读取失败，请先点击“恢复默认外观”，不会影响饮食或训练记录。'); apply(); return; }
    try { localStore.setItem(key, JSON.stringify(next)); settings = next; apply(); }
    catch { toast('外观设置保存失败，请检查浏览器存储空间。'); apply(); }
  }
  function showImage(blob) {
    if (backgroundUrl) URL.revokeObjectURL(backgroundUrl);
    backgroundUrl = blob ? URL.createObjectURL(blob) : undefined;
    if (backgroundUrl && legacyImageSetting) { legacyImageSetting = false; change({ ...settings, backgroundMode: 'image' }); }
    $('#background-status').textContent = backgroundUrl ? '背景图片已保存在本机，可切换到图片背景。' : '未设置图片，可以使用主题或纯色背景。';
    apply();
  }
  $('#appearance-button').addEventListener('click', () => $('#appearance-dialog').showModal());
  $('#close-appearance').addEventListener('click', () => $('#appearance-dialog').close());
  for (const input of document.querySelectorAll('#appearance-dialog input[type=radio]')) input.addEventListener('change', () => {
    if (input.name === 'backgroundMode' && input.value === 'image' && !backgroundUrl) { toast('请先选择背景图片。'); apply(); return; }
    change({ ...settings, [input.name]: input.value });
  });
  $('#glass-opacity').addEventListener('input', event => change({...settings,glassOpacity:Number(event.target.value)}));
  $('#button-hue').addEventListener('input', event => change({ ...settings, buttonHue: Number(event.target.value) }));
  $('#text-hue').addEventListener('input', event => change({ ...settings, textHue: Number(event.target.value) }));
  $('#solid-color').addEventListener('input', event => change({ ...settings, solidColor: event.target.value, backgroundMode: 'solid' }));
  $('#background-opacity').addEventListener('input', event => change({ ...settings, opacity: Number(event.target.value) }));
  $('#background-upload').addEventListener('change', async event => {
    const file = event.target.files[0];
    if (!file || busy) return;
    busy = true; apply(); $('#background-status').textContent = '正在处理并保存图片…';
    try {
      const blob = await prepareBackground(file);
      await backgroundStore('put', blob);
      showImage(blob); change({ ...settings, backgroundMode: 'image' }); toast('背景图片已保存');
    } catch (error) { $('#background-status').textContent = `${error.message} 原背景保持不变。`; toast(error.message); }
    finally { busy = false; event.target.value = ''; apply(); }
  });
  $('#remove-background').addEventListener('click', async () => {
    busy = true; apply();
    try { await backgroundStore('delete'); showImage(); if (settings.backgroundMode === 'image') change({ ...settings, backgroundMode: 'theme' }); toast('已移除背景图片'); }
    catch { toast('移除失败，请检查浏览器图片存储权限。'); }
    finally { busy = false; apply(); }
  });
  $('#reset-appearance').addEventListener('click', () => {
    try { localStore.setItem(key, JSON.stringify(DEFAULT_APPEARANCE)); settingsReadable = true; settings = { ...DEFAULT_APPEARANCE }; apply(); toast('已恢复默认配色与按钮，背景图片保留，可单独移除'); }
    catch { toast('恢复失败，请检查浏览器存储权限。'); }
  });
  apply();
  $('#appearance-status').textContent = settingsReadable ? '即时预览并自动保存，仅对当前浏览器生效。' : '外观设置读取失败，已临时使用默认样式。可恢复默认外观，不影响其他数据。';
  backgroundStore('get').then(blob => {
    if (blob instanceof Blob && ['image/webp', 'image/png', 'image/jpeg'].includes(blob.type)) showImage(blob);
    else if (blob !== undefined) $('#background-status').textContent = '已保存的背景数据无效，请重新上传图片。';
  }).catch(() => { $('#background-status').textContent = '本地图片存储不可用。可切换配色与按钮，上传图片需允许浏览器本地存储。'; })
    .finally(() => { busy = false; apply(); });
  return { getSettings: () => ({ ...settings }) };
}
