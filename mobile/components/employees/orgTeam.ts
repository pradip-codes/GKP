/** Who belongs to which branch and who reports to whom. Same rules as the website's Team Hierarchy. */
export type Branch = 'PUNE' | 'PATNA' | 'OTHER';
export type Level = 'BRANCH_HEAD' | 'SENIOR_MANAGER' | 'MANAGER' | 'TEAM_LEADER' | 'TC' | '';

/** The level below each level, and the field that links it to the level above */
export const CHILD: Partial<Record<Level, { level: Level; link: string; label: string }>> = {
  SENIOR_MANAGER: { level: 'MANAGER', link: 'senior_manager_id', label: 'Managers' },
  MANAGER: { level: 'TEAM_LEADER', link: 'manager_id', label: 'Team Leaders' },
  TEAM_LEADER: { level: 'TC', link: 'team_leader_id', label: 'TCs' },
};

export const levelOf = (emp: any): Level => {
  const raw = String(emp?.hierarchy_level || '').trim().toUpperCase().replace(/\s+/g, '_');
  if (raw === 'TL') return 'TEAM_LEADER';
  if (raw === 'TELECALLER') return 'TC';
  if (raw) return raw as Level;
  const role = String(emp?.designation || '').trim().toUpperCase();
  if (role.includes('BRANCH HEAD')) return 'BRANCH_HEAD';
  if (role.includes('SENIOR MANAGER')) return 'SENIOR_MANAGER';
  if (role.includes('TEAM LEADER') || role === 'TL') return 'TEAM_LEADER';
  if (role.includes('TELECALLER') || role === 'TC') return 'TC';
  return role.includes('MANAGER') && !role.includes('HR') ? 'MANAGER' : '';
};

const branchCode = (value: any): Branch | null => {
  const text = String(value || '').trim().toUpperCase();
  if (!text) return null;
  return text.includes('PATNA') ? 'PATNA' : text.includes('PUNE') ? 'PUNE' : 'OTHER';
};

export function buildOrg(team: any[]) {
  const byId = new Map(team.map((e) => [String(e.id), e]));
  // Without a branch of their own, people take it from whoever they report to
  const findBranch = (emp: any, depth = 0): Branch | null => {
    if (!emp) return null;
    const own = branchCode(emp.branch_code);
    if (own || depth >= 6) return own;
    for (const id of [emp.team_leader_id, emp.manager_id, emp.senior_manager_id, emp.branch_head_id]) {
      const found = id ? findBranch(byId.get(String(id)), depth + 1) : null;
      if (found) return found;
    }
    return null;
  };
  const inBranch: Record<Branch, any[]> = { PUNE: [], PATNA: [], OTHER: [] };
  team.forEach((e) => inBranch[findBranch(e) || 'OTHER'].push(e));

  const reportsOf = (emp: any) => {
    const child = CHILD[levelOf(emp)];
    return child ? team.filter((e) => levelOf(e) === child.level && String(e[child.link]) === String(emp.id)) : [];
  };
  const headOf = (branch: Branch) => inBranch[branch].find((e) => levelOf(e) === 'BRANCH_HEAD') || null;
  const seniorsOf = (branch: Branch) => {
    const head = headOf(branch);
    const here = inBranch[branch].filter((e) => levelOf(e) === 'SENIOR_MANAGER');
    if (!head) return here;
    const linked = team.filter((e) => levelOf(e) === 'SENIOR_MANAGER' && String(e.branch_head_id) === String(head.id));
    return [...linked, ...here.filter((e) => !linked.includes(e))];
  };
  /** People the steps from Senior Manager down to TC never reach, because a reporting link is missing */
  const unlinkedOf = (branch: Branch) => {
    const reached = new Set<string>();
    const visit = (emp: any) => {
      if (reached.has(String(emp.id))) return;
      reached.add(String(emp.id));
      reportsOf(emp).forEach(visit);
    };
    const head = headOf(branch);
    if (head) reached.add(String(head.id));
    seniorsOf(branch).forEach(visit);
    return inBranch[branch].filter((e) => !reached.has(String(e.id)));
  };
  return { inBranch, reportsOf, headOf, seniorsOf, unlinkedOf };
}
