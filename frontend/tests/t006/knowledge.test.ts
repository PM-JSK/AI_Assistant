/** URL black-box; intercept EVERY API request. Never touches preview data/providers.
 * Existing public prototype labels are used; no component API is invented.
 */
import {test,expect} from 'vitest'
import {chromium} from 'playwright'
for(const [width,height] of [[1440,900],[1024,768],[390,844]]) {
 test(`B01 knowledge upload control and empty list ${width}`,async()=>{
  const browser=await chromium.launch(process.env.T005_BROWSER_CHANNEL?{channel:process.env.T005_BROWSER_CHANNEL}:{})
  const page=await browser.newPage({viewport:{width,height}})
  const unexpected:string[]=[]
  try {
   await page.route('**/api/**',route=>{
    const p=new URL(route.request().url()).pathname
    const values:Record<string,unknown>={'/api/sessions/current':{account_id:'t006'},'/api/health':{reply_mode:'real'},'/api/tasks':{items:[]},'/api/documents':{items:[]}}
    if(!(p in values)){unexpected.push(p);return route.fulfill({status:404,json:{success:false,error:'unexpected test API'}})}
    return route.fulfill({json:{success:true,data:values[p],error:null,error_code:null,message:'ok'}})
   })
   await page.goto('http://127.0.0.1:5199/#knowledge')
   await page.getByLabel('上传 Markdown').waitFor({timeout:5000})
   expect(await page.getByLabel('上传 Markdown').getAttribute('type')).toBe('file')
   expect(await page.locator('main').innerText()).toContain('暂无文档')
   await page.reload()
   await page.getByLabel('上传 Markdown').waitFor()
   expect(unexpected).toEqual([])
   expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true)
   await page.screenshot({path:`tests/t006/knowledge-${width}.png`,fullPage:true})
  }finally{await browser.close()}
 },15000)
}
for(const count of [1,2])test(`B02 conflict sources ${count}`,async()=>{
 const browser=await chromium.launch(process.env.T005_BROWSER_CHANNEL?{channel:process.env.T005_BROWSER_CHANNEL}:{})
 const page=await browser.newPage()
 try{
  const sources=Array.from({length:count},(_,i)=>({section_id:`s${i}`,version_id:'v1',title:'差旅.md',path:`住宿${i}`,content_snapshot:i?'住宿上限800元。':'住宿上限500元。住宿上限800元。'}))
  await page.route('**/api/**',route=>{
   const p=new URL(route.request().url()).pathname
   const task={id:'t006',title:'住宿上限多少？'}
   const values:Record<string,unknown>={'/api/sessions/current':{account_id:'t006'},'/api/health':{reply_mode:'real'},'/api/tasks':{items:[task]},'/api/tasks/t006':{task,active_job:null,messages:[{id:'m',role:'assistant',job_id:null,text:'两处依据矛盾',is_simulated:false,sources,conflict_evidence:[{quote:'住宿上限500元。'},{quote:'住宿上限800元。'}]}]}}
   return route.fulfill({json:{success:true,data:values[p],error:null,error_code:null,message:'ok'}})
  })
  await page.goto('http://127.0.0.1:5199/#task/t006')
  for(let i=0;i<2;i++){
   await page.getByRole('button',{name:/查看来源/}).click()
   expect(await page.locator('.sources section').count()).toBe(count)
   expect(await page.locator('.sources blockquote').allTextContents()).toEqual(['住宿上限500元。','住宿上限800元。'])
   await page.getByRole('button',{name:/收起来源/}).click()
   await page.reload()
  }
 }finally{await browser.close()}
},15000)
