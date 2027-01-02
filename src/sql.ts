/** The same SQL files that `tl` and AIs use. The page brings its own copy, so it works in every version of Treeline. */
type Value = string | number | boolean | null;

/** `$name` in the files becomes `?`, which every version of Treeline understands. */
export function fill(sql: string, values: Record<string, Value>): [sql: string, params: Value[]] {
  const params: Value[] = [];
  const text = sql.replace(/'(?:[^']|'')*'|--[^\n]*|\$([a-z_]+)/g, (found, name) => {
    if (!name) return found;
    params.push(values[name] ?? null);
    return "?";
  });
  return [text, params];
}
