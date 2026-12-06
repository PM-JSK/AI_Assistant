import type {V2Fixtures} from '../../types/v2';
export const demoCredentials={username:'admin',password:'admin'};
const prompts=[['入职流程查询','考勤制度查询','帮我申请增加电脑内存','帮我预订会议室','帮我申请一台显示器'],['门禁设备离线问题怎么解决','帮我生成一份园区摄像头故障分析报告','分析摄像头频繁掉线的可能原因并给出排查步骤','门禁刷卡成功但无法开门如何排查','汇总所选项目近七天的设备告警'],['查询各区域的摄像头销售总和','用折线图展示各机型的出货量趋势','对比各区域本月与上月销售额','统计本季度销量排名前十的机型','分析近六个月各产品线销售额及占比变化']];
export const defaultV2Fixtures:V2Fixtures={
 experts:['知识与办公助手','设备分析专家','运营分析专家'].map((name,i)=>({id:'expert-'+i,name})),
 projects:['黄龙风景区智慧景区项目','海鹰科技园智慧园区项目'].map((name,i)=>({id:'project-'+i,name})),
 scenarios:prompts.flatMap((list,i)=>list.map((prompt,j)=>({id:`scenario-${i}-${j}`,expertId:'expert-'+i,prompt,kind:(['knowledge','device','business'] as const)[i]}))),
 knowledge:[{id:'company-guide',company:true,projectIds:[],enabled:true,text:'模拟制度：考勤异常请联系部门负责人；入职请准备材料并确认到岗日期。'},{id:'device-guide',company:false,projectIds:['project-0'],enabled:true,text:'模拟排查：检查供电、网络连接与设备日志，确认恢复后持续观察。'},{id:'device-b',company:false,projectIds:['project-1'],enabled:true,text:'海鹰模拟排查：检查控制器供电与交换机端口。'}],
 sales:['project-0','project-1'].flatMap((projectId,i)=>['2026年11月','本月','上月','本季度','近六个月'].flatMap(period=>['销量','销售额','出货量'].map(metric=>({projectId,period,metric,value:(i+1)*120,unit:metric==='销售额'?'元':'台'}))))
};

export const defaultKnowledgeFixtures:import('../../types/knowledge').KnowledgeFixtures={libraries:['公司制度库','流程规范库','产品资料库','行业领域知识库','项目案例库','设备说明与协议库','政策法规库','最佳实践与案例库'].map((name,i)=>({id:'library-'+i,name})),documents:[],uploadText:'模拟资料：制度 验收 维护 流程。',parseFailures:[]};
