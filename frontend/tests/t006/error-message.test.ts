/** T006 AC036: machine failure codes must explain failure to the user.
 * No real API writes/provider calls; all API routes intercepted.
 */
import {test,expect} from 'vitest'
import {chromium} from 'playwright'
test('T006 AC036 deadline after refresh has a readable explanation',async()=>{
 const browser=await chromium.launch(process.env.T005_BROWSER_CHANNEL?{channel:process.env.T005_BROWSER_CHANNEL}:{})
 const page=await browser.newPage()
 try{
  await page.route('**/api/**',route=>{
   const path=new URL(route.request().url()).pathname
   const task={id:'deadline',title:'住宿上限多少？'}
   const values:Record<string,unknown>={
    '/api/sessions/current':{account_id:'t006'},'/api/health':{reply_mode:'real'},'/api/tasks':{items:[task]},
    '/api/tasks/deadline':{task,active_job:null,messages:[{id:'u',job_id:'expired',role:'user',text:'请再说明住宿上限',is_simulated:false,sources:[],conflict_evidence:[]}]},
    '/api/jobs/expired':{id:'expired',status:'failed',error:'DEADLINE'}
   }
   return route.fulfill({json:{success:true,data:values[path],error:null,error_code:null,message:'ok'}})
  })
  await page.goto('http://127.0.0.1:5199/?t006-deadline#task/deadline')
  await page.getByRole('alert').waitFor();await page.reload();await page.getByRole('alert').waitFor()
  expect(await page.getByRole('alert').innerText()).toMatch(/超时|截止|失败/)
 }finally{await browser.close()}
},15000)
