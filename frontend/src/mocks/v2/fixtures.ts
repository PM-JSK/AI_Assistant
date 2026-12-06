import type {V2Fixtures,OfficeScenario} from '../../types/v2';
export const demoCredentials={username:'admin',password:'admin'};
const prompts=[['入职流程查询','考勤制度查询','帮我申请增加电脑内存','帮我预订会议室','帮我申请一台显示器'],['门禁设备离线问题怎么解决','帮我生成一份园区摄像头故障分析报告','分析摄像头频繁掉线的可能原因并给出排查步骤','门禁刷卡成功但无法开门如何排查','汇总所选项目近七天的设备告警'],['查询各区域的摄像头销售总和','用折线图展示各机型的出货量趋势','对比各区域本月与上月销售额','统计本季度销量排名前十的机型','分析近六个月各产品线销售额及占比变化']];
export const defaultV2Fixtures:V2Fixtures={
 experts:['知识与办公助手','设备分析专家','运营分析专家'].map((name,i)=>({id:'expert-'+i,name})),
 projects:['黄龙风景区智慧景区项目','海鹰科技园智慧园区项目'].map((name,i)=>({id:'project-'+i,name})),
 scenarios:[...prompts.flatMap((list,i)=>list.map((prompt,j)=>({id:`scenario-${i}-${j}`,expertId:'expert-'+i,prompt,kind:i===0&&j>=2?'office' as const:(['knowledge','device','business'] as const)[i],...(i===0&&j>=2?{officeScenario:({2:'memory',3:'meeting',4:'material'} as Record<number,OfficeScenario>)[j]}:{})}))),
  ...(['onboarding','policy','material','permission','memory','meeting'] as const).map((officeScenario,i)=>({id:`office-${officeScenario}`,expertId:'expert-0',prompt:['入职跟踪','制度导航','物料申请','系统权限申请','内存适配申请','会议室预订'][i],kind:'office' as const,officeScenario,recommendation:false}))],
 knowledge:[{id:'company-guide',company:true,projectIds:[],enabled:true,text:'示例制度：考勤异常请联系部门负责人；入职请准备材料并确认到岗日期。'},{id:'device-guide',company:false,projectIds:['project-0'],enabled:true,text:'示例资料 · 门禁与摄像头设备排查\n\n门禁设备离线时，先检查供电、网络连接与控制器日志，记录现场现象和时间。\n\n摄像头频繁掉线时，逐项核对交换机端口、供电和链路状态。以上为资料中的示例步骤，未读取实际设备状态。\n\n复核与记录\n确认恢复后持续观察，保存处理记录；仍有异常时交负责人员进一步核实。'},{id:'device-b',company:false,projectIds:['project-1'],enabled:true,text:'海鹰示例排查：检查控制器供电与交换机端口。'}],
 sales:['project-0','project-1'].flatMap((projectId,i)=>['2026年11月','本月','上月','本季度','近六个月'].flatMap(period=>['销量','销售额','出货量'].map(metric=>({projectId,period,metric,value:(i+1)*120,unit:metric==='销售额'?'元':'台'}))))
};

export const defaultKnowledgeFixtures:import('../../types/knowledge').KnowledgeFixtures={libraries:['公司制度库','流程规范库','产品资料库','行业领域知识库','项目案例库','设备说明与协议库','政策法规库','最佳实践与案例库'].map((name,i)=>({id:'library-'+i,name})),documents:[],uploadText:'预设预览：制度 验收 维护 流程。以下为预设内容，未提取上传文件全文。',parseFailures:[]};

export const defaultSkillFixtures:import('../../types/skills').SkillContent[]=['入职跟踪','物料申请','内存适配申请','系统权限申请','会议室预订','设备异常与故障分析','告警排查','排障 SOP 生成','运维与分析报告生成'].map((displayName,i)=>({displayName,category:i<5?'office':'operations',raw:`---\nname: skill-${i+1}\ndescription: "${displayName}的模拟说明与处理指引"\n---\n\n# 执行指引\n\n收集${displayName}所需信息，整理检查步骤并记录结果。当前为模拟演示，不执行脚本或调用外部系统。\n`,resources:[]}));
