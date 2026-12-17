WITH cfg AS (
  SELECT cutoff, days FROM config
),
win AS (
  SELECT
    c.uid AS uid,
    c.arm AS arm,
    c.region AS region,
    c.start AS start,
    c.start + (SELECT days FROM cfg) * 86400 AS win_end,
    CASE WHEN (SELECT days FROM cfg) = 7 THEN 86400 ELSE 259200 END AS retain_lookback
  FROM cohort AS c
),
ev AS (
  SELECT
    w.uid AS uid,
    e.kind AS kind,
    e.cents AS cents,
    e.ts AS ts,
    w.win_end AS win_end,
    w.retain_lookback AS retain_lookback
  FROM win AS w
  JOIN clean AS e
    ON e.uid = w.uid
   AND e.ts >= w.start
   AND e.ts < w.win_end
),
agg AS (
  SELECT
    uid,
    MAX(CASE WHEN kind = 'purchase' THEN 1 ELSE 0 END) AS buyer,
    MAX(CASE WHEN kind = 'visit' AND ts >= win_end - retain_lookback THEN 1 ELSE 0 END) AS retained,
    SUM(CASE WHEN kind = 'purchase' THEN cents
             WHEN kind = 'refund' THEN -cents
             ELSE 0 END) AS net
  FROM ev
  GROUP BY uid
)
SELECT
  w.uid AS uid,
  w.arm AS arm,
  w.region AS region,
  COALESCE(a.buyer, 0) AS buyer,
  COALESCE(a.retained, 0) AS retained,
  COALESCE(a.net, 0) AS net
FROM win AS w
LEFT JOIN agg AS a
  ON a.uid = w.uid