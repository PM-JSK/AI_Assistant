import {expect,test} from 'vitest';
import {patchSkillForm,projectSkillForm} from '../../src/services/skillEditor';

// Independent regression for confirmed TC1/AC088/089. A form edit must not
// generate invalid YAML or silently change the user's multiline string.
test('T011 AC088 single-quoted description preserves multiline form input',()=>{
 const raw="---\nname: inspect\ndescription: 'original'\nx-extra: preserved\n---\n# 执行指引\nbody\n";
 const description='第一行\n第二行';
 const result=patchSkillForm(raw,{description});
 expect(result.issues.filter(i=>i.severity==='error')).toEqual([]);
 expect(projectSkillForm(result.raw).description,JSON.stringify(result,null,2)).toBe(description);
 expect(projectSkillForm(result.raw).locked).toEqual([]);
 expect(result.raw).toContain('x-extra: preserved');
});
