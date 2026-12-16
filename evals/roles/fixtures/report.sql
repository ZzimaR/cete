WITH base AS (
  SELECT region, arm, buyer, retained, net FROM outcomes
  UNION ALL
  SELECT 'ALL' AS region, arm, buyer, retained, net FROM outcomes
),
grp AS (
  SELECT
    region,
    arm,
    COUNT(*) AS n,
    SUM(buyer) AS buyers,
    SUM(retained) AS retained,
    SUM(net) AS net
  FROM base
  GROUP BY region, arm
),
rated AS (
  SELECT
    region,
    arm,
    n,
    buyers,
    retained,
    net,
    CAST(ROUND(10000.0 * buyers / n) AS INTEGER) AS rate_bp
  FROM grp
)
SELECT
  r.region AS region,
  r.arm AS arm,
  r.n AS n,
  r.buyers AS buyers,
  r.retained AS retained,
  r.net AS net,
  r.rate_bp AS rate_bp,
  CASE
    WHEN r.arm = 'C' THEN 0
    ELSE r.rate_bp - (SELECT c.rate_bp FROM rated AS c
                      WHERE c.region = r.region AND c.arm = 'C')
  END AS lift_bp
FROM rated AS r
ORDER BY r.region, r.arm