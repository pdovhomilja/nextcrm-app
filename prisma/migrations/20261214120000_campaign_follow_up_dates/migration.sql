-- Data fix, no schema change. The approval lock reads a follow-up's dates: "scheduled_at"
-- without "sent_at" means that it still waits. Until now only the campaign wizard set
-- "scheduled_at", and nothing set "sent_at". This sets both for the follow-ups of campaigns
-- whose first email is going out or is out, so that those still waiting are locked and
-- finished campaigns are not. Other campaigns get the dates when they are sent or resumed.
-- A follow-up is done when it has sends, or was due and the campaign is finished. One without
-- a date that would be past due keeps none. Running it again changes nothing.
UPDATE "crm_campaign_steps" AS st
SET "scheduled_at" = d."due",
    "sent_at" = CASE WHEN d."ran" OR (d."status" <> 'sending' AND d."due" <= now()) THEN LEAST(d."due", now()) END
FROM (
  SELECT s."id", c."status",
    GREATEST(s."scheduled_at", COALESCE(c."sent_at", c."scheduled_at", now()) + s."delay_days" * interval '1 day') AS "due",
    EXISTS (SELECT 1 FROM "crm_campaign_sends" x WHERE x."step_id" = s."id") AS "ran"
  FROM "crm_campaign_steps" s
  JOIN "crm_campaigns" c ON c."id" = s."campaign_id"
  WHERE s."order" > 0 AND c."deletedAt" IS NULL AND c."status" IN ('sending', 'sent', 'no_recipients')
) AS d
WHERE st."id" = d."id" AND st."sent_at" IS NULL
  AND (st."scheduled_at" IS NOT NULL OR d."due" > now() OR d."status" = 'sending');
