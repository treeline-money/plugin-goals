-- People and AIs know names. An id fits too, if there are two with the same name.
SELECT CASE WHEN count(*) > 1 THEN error('There are several goals called ' || $name || ': ' || string_agg(id, ', ') || '. Send one of these as the name') END
FROM plugin_goals.goals WHERE id = $name OR lower(name) = lower($name);

SELECT CASE WHEN count(*) > 0 THEN error(min(problem)) END
FROM (
  SELECT CASE
      WHEN count(DISTINCT a.account_id) = 0 THEN 'There is no account called ' || n.account || '. There are ' || (SELECT string_agg(coalesce(nullif(nickname, ''), name), ', ') FROM accounts)
      WHEN count(DISTINCT a.account_id) > 1 THEN 'There are several accounts called ' || n.account || ': ' || string_agg(a.account_id, ', ') || '. Send one of these instead'
      WHEN any_value(n.percent) IS NOT NULL AND any_value(n.amount) IS NOT NULL THEN n.account || ' can have percent or amount, not both' END AS problem
  FROM (SELECT e->>'account' AS account, e->>'percent' AS percent, e->>'amount' AS amount FROM (SELECT unnest($accounts::JSON[]) AS e)) n
  LEFT JOIN accounts a ON a.account_id = n.account OR lower(a.name) = lower(n.account) OR lower(a.nickname) = lower(n.account)
  GROUP BY n.account
) WHERE problem IS NOT NULL;

SELECT CASE WHEN count(*) > 0 THEN error('There is no ' || min(what) || ' to remove, only by, accounts and picture') END
FROM (SELECT unnest($remove) AS what) WHERE what NOT IN ('by', 'accounts', 'picture');

INSERT INTO plugin_goals.goals (id, name, target_amount)
SELECT uuid()::VARCHAR, trim($name), coalesce($target, error(trim($name) || ' is new, so it needs a target'))
WHERE NOT EXISTS (SELECT 1 FROM plugin_goals.goals WHERE id = $name OR lower(name) = lower($name));

UPDATE plugin_goals.goals SET
  name = coalesce(trim($new_name), name),
  target_amount = coalesce($target, target_amount),
  target_date = CASE WHEN list_contains($remove, 'by') THEN NULL ELSE coalesce($by, target_date) END,
  starting_balance = coalesce($saved, starting_balance),
  icon = coalesce($icon, icon),
  color = coalesce($color, color),
  image_url = CASE WHEN list_contains($remove, 'picture') THEN NULL ELSE coalesce($picture, image_url) END,
  currency = coalesce(upper($currency), currency),
  completed = coalesce($completed, completed),
  completed_at = CASE WHEN $completed IS NULL THEN completed_at WHEN NOT $completed THEN NULL ELSE coalesce(completed_at, CURRENT_TIMESTAMP::TIMESTAMP) END,
  allocations = CASE WHEN list_contains($remove, 'accounts') THEN NULL WHEN $accounts IS NULL THEN allocations ELSE (
    SELECT to_json(list({
      'account_id': a.account_id,
      'allocation_type': CASE WHEN n.amount IS NULL THEN 'percentage' ELSE 'fixed' END,
      'allocation_value': coalesce(n.amount, n.percent, 100)
    }))
    FROM (SELECT e->>'account' AS account, (e->>'percent')::DOUBLE AS percent, (e->>'amount')::DOUBLE AS amount FROM (SELECT unnest($accounts::JSON[]) AS e)) n
    JOIN accounts a ON a.account_id = n.account OR lower(a.name) = lower(n.account) OR lower(a.nickname) = lower(n.account)
  ) END,
  updated_at = CURRENT_TIMESTAMP
WHERE id = $name OR lower(name) = lower($name)
