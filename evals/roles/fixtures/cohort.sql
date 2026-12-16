WITH first_assign AS (
  SELECT
    a.uid AS uid,
    a.ts AS start,
    a.arm AS arm,
    a.region AS region,
    a.bot AS bot,
    ROW_NUMBER() OVER (
      PARTITION BY a.uid
      ORDER BY a.ts ASC, a.seq ASC
    ) AS rn
  FROM assignments AS a
)
SELECT uid, start, arm, region
FROM first_assign
WHERE rn = 1
  AND bot = 0
  AND start + (SELECT days FROM config) * 86400 <= (SELECT cutoff FROM config)