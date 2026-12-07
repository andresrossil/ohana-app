type Version = { id: string; family_id?: string | null; version: number; state: string };

export function formulaVersionGroups<T extends Version>(formulas: T[]) {
  const byFamily = new Map<string, T[]>();
  for (const formula of formulas) {
    const key = formula.family_id ? "family:" + formula.family_id : "version:" + formula.id;
    const group = byFamily.get(key);
    if (group) group.push(formula);
    else byFamily.set(key, [formula]);
  }
  return Array.from(byFamily, ([key, group]) => {
    const [primary, ...history] = group.slice().sort((a, b) =>
      Number(b.state === "current") - Number(a.state === "current") || Number(b.version) - Number(a.version));
    return { key, primary, history };
  });
}
