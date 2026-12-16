WITH ranked AS (
  SELECT
    e.id AS id,
    e.uid AS uid,
    e.ts AS ts,
    e.kind AS kind,
    e.cents AS cents,
    e.deleted AS deleted,
    ROW_NUMBER() OVER (
      PARTITION BY e.id
      ORDER BY e.rev DESC, e.received DESC
    ) AS rn
  FROM events AS e
  JOIN config AS c
    ON e.received <= c.cutoff
)
SELECT id, uid, ts, kind, cents
FROM ranked
WHERE rn = 1
  AND deleted = 0
  AND ts < (SELECT cutoff FROM config)