/** Regression: T005 B06 / AC028 failed job must remain visible after refresh.
 * Reviewed DTO: user.job_id resolves persisted Job.payload.message_id;
 * terminal job remains absent from active_job. SQLite coverage in test_t005.py.
 * Browser network mock only; no model calls or backend writes.
 */
import { expect, test } from 'vitest'
import { chromium } from 'playwright'
test('T005 AC028 failed task restores its error after refresh', async () => {
 const browser=await chromium.launch(process.env.T005_BROWSER_CHANNEL?{channel:process.env.T005_BROWSER_CHANNEL}:{})
 const page=await browser.newPage()
 const task={id:'failed-task',title:'客户端启动失败'}
 try {
  await page.route('**/api/**', route=>{
   const path=new URL(route.request().url()).pathname
   let data: unknown
   if(path==='/api/sessions/current')data={account_id:'t005'}
   else if(path==='/api/health')data={reply_mode:'real'}
   else if(path==='/api/tasks')data={items:[task]}
   else if(path==='/api/tasks/failed-task')data={task,messages:[{id:'user-1',job_id:'failed-job',role:'user',text:'客户端启动失败',is_simulated:false,sources:[],conflict_evidence:[]}],active_job:null}
   else if(path==='/api/jobs/failed-job')data={id:'failed-job',status:'failed',error:'测试服务不可用'}
   else return route.fulfill({status:404,json:{success:false,data:null,error:'不存在',error_code:'NOT_FOUND',message:null}})
   return route.fulfill({json:{success:true,data,error:null,error_code:null,message:'ok'}})
  })
  await page.goto('http://127.0.0.1:5199/?failed-recovery#task/failed-task')
  await page.locator('.message.user').waitFor()
  await page.reload()
  await page.locator('.message.user').waitFor()
  await expect.poll(()=>page.getByRole('alert').count(),{timeout:3000}).toBe(1)
  expect(await page.getByRole('alert').innerText()).toContain('测试服务不可用')
 }finally{await browser.close()}
},15000)
