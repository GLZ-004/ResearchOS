const {chromium}=require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const fs=require('node:fs');
(async()=>{
  const browser=await chromium.launch({channel:'msedge',headless:true});
  try {
    const page=await browser.newPage();
    const family=fs.readFileSync('src/styles.css','utf8').match(/font-family:\s*([^;]+)/)[1];
    await page.setContent(`<style>body {font-family:${family};font-size:20px}</style><span id="chinese">待办正在进行已完成样品科研记录</span>`);
    await page.evaluate(()=>document.fonts.ready);
    const client=await page.context().newCDPSession(page);
    await client.send('DOM.enable');await client.send('CSS.enable');
    const {root}=await client.send('DOM.getDocument');
    const {nodeId}=await client.send('DOM.querySelector',{nodeId:root.nodeId,selector:'#chinese'});
    const {fonts}=await client.send('CSS.getPlatformFontsForNode',{nodeId});
    console.log(JSON.stringify({configuredFamily:family,renderedChineseFonts:fonts},null,2));
  } finally {await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
