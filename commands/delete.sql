SELECT CASE count(*) WHEN 1 THEN NULL WHEN 0 THEN error('There is no goal called ' || $name)
  ELSE error('There are several goals called ' || $name || ': ' || string_agg(id, ', ') || '. Send one of these as the name') END
FROM plugin_goals.goals WHERE id = $name OR lower(name) = lower($name);
DELETE FROM plugin_goals.goals WHERE id = $name OR lower(name) = lower($name)
