import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
const baseMessages = JSON.parse(fs.readFileSync('src/renderer/src/locales/messages.json','utf8'));
const runtimeMessages = JSON.parse(fs.readFileSync('src/renderer/src/locales/runtime-messages.json','utf8'));
for (const key of Object.keys(runtimeMessages)) assert.ok(!baseMessages[key], `Duplicate translation: ${key}`);
const messages = {...baseMessages, ...runtimeMessages};
const placeholders = text => [...text.matchAll(/\{\d+\}/g)].map(match=>match[0]).sort();
for(const [key, translations] of Object.entries(messages)) {
  assert.equal(translations.length,3,key);
  for(const text of translations) {
    assert.ok(text.trim(),key);
    assert.deepEqual(placeholders(text),placeholders(key),key);
  }
}
for(const name of ['ContentSeries','DesktopSettings','Operations','VirtualGrid','ImageEditor','PublishPreview','PublishChecks','FirstPublishGuide','Accounts','ContentStudio','CaptionTools','App','CaptionEditor','ImageGenerator','PlatformSettings','PublishHistory','LocalSchedules','RunLogs','LanguageSelect']) {
  const source=fs.readFileSync(`src/renderer/src/${name}.tsx`,'utf8');
  const ast=ts.createSourceFile(name,source,99,true,ts.ScriptKind.TSX);
  function visit(node) {
    {
      if (ts.isJsxText(node)) assert.ok(!/[\u4e00-\u9fff]/.test(node.text), `Untranslated JSX in ${name}: ${node.text}`);
      if (ts.isJsxAttribute(node) && node.initializer && ts.isStringLiteral(node.initializer)) assert.ok(!/[\u4e00-\u9fff]/.test(node.initializer.text), `Untranslated attribute in ${name}`);
    }
    // Cover labels passed through arrays/conditionals and status setters as well as t('literal').
    if (ts.isStringLiteral(node) && /[\u4e00-\u9fff]/.test(node.text)) {
      const nativeLanguageName = name === 'CaptionTools' && ['简体中文','繁體中文','日本語'].includes(node.text);
      assert.ok(nativeLanguageName || messages[node.text], `Missing UI message in ${name}: ${node.text}`);
    }
    if(ts.isCallExpression(node)&&node.expression.getText(ast)==='t'&&ts.isStringLiteral(node.arguments[0])) assert.ok(messages[node.arguments[0].text],`Missing translation: ${node.arguments[0].text}`);
    ts.forEachChild(node,visit);
  }
  visit(ast);
}
const storage=new Map();
const sandbox={exports:{},document:{documentElement:{}},localStorage:{getItem:key=>storage.get(key),setItem:(key,value)=>storage.set(key,value)},require:name=>name==='react'?{useSyncExternalStore:(_subscribe,getSnapshot)=>getSnapshot()}:messages};
vm.runInNewContext(ts.transpileModule(fs.readFileSync('src/renderer/src/i18n.ts','utf8'),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,esModuleInterop:true}}).outputText,sandbox);
const {t,setLanguage,translateMessage}=sandbox.exports;
assert.equal(sandbox.document.documentElement.lang,'en');
for(const [language,index] of [['en',0],['ja',1],['ko',2]]) {
  setLanguage(language);
  assert.equal(t('素材库'),messages['素材库'][index]);
  assert.equal(t('已创建 {0} 条发布草稿。',[7]),messages['已创建 {0} 条发布草稿。'][index].replace('{0}','7'));
  assert.equal(t('unknown'),'unknown');
  assert.equal(t('{0}', ['$& {1}']),'$& {1}');
  assert.equal(translateMessage("Error invoking remote method 'backend:account': Error: 请先登录，登录后才可使用 AI 功能。"),t('请先登录，登录后才可使用 AI 功能。'));
  assert.equal(translateMessage('超过 512 MB 上限'),t('超过 {0} MB 上限',[512]));
  assert.equal(translateMessage('时长须为 大于 0–600 秒'),t('时长须为 {0}–{1} 秒',[t('大于 0'),600]));
  assert.equal(translateMessage('X：视频文案及标签合计超过应用 280 字符校验上限'),t('{0}：视频文案及标签合计超过应用 {1} 字符校验上限',['X',280]));
  assert.equal(translateMessage('请先登录，登录后才可使用 AI 功能。 原草稿已保留。'),t('请先登录，登录后才可使用 AI 功能。')+' '+t('原草稿已保留。'));
  assert.equal(translateMessage('请检查浏览器页面\n账号或密码错误。'),t('请检查浏览器页面')+'\n'+t('账号或密码错误。'));
  assert.equal(translateMessage('外部平台自定义错误 $& {1}'), '外部平台自定义错误 $& {1}');
  assert.equal(translateMessage(runtimeMessages['正在签到…'][0]),t('正在签到…'));
}
setLanguage('zh-CN');assert.equal(t('素材库'),'素材库');
assert.equal(translateMessage('Sign in to use AI features.'),'请先登录，登录后才可使用 AI 功能。');
setLanguage('invalid');assert.equal(sandbox.document.documentElement.lang,'zh-CN');
console.log('PASS: complete message coverage, placeholder parity, interpolation, fallback, and language validation');
