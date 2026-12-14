-- Data fix, no schema change. The approval lock reads a follow-up's dates: "scheduled_at"
-- without "sent_at" means that it still waits. Until now only the campaign wizard set
-- "scheduled_at", and nothing set "sent_at". This sets both for the follow-ups of campaigns
-- whose first email is going out or is out, so that those still waiting are locked and
-- finished campaigns are not. Other campaigns get the dates when they are sent or resumed.
-- A follow-up is done when one of its emails went out after the campaign was finished, or
-- when it was due. (Emails from before that can be from before a resume, after which it waits
-- again.) One that would be past due, or whose due date is not known, gets no date.
-- Running it again changes nothing, except what the old version of the app did meanwhile and
-- follow-ups that became due.
UPDATE "crm_campaign_steps" AS st
SET "scheduled_at" = d."due",
    "sent_at" = CASE WHEN d."ran" OR (d."status" <> 'sending' AND d."due" <= now()) THEN LEAST(d."due", now()) END
FROM (
  SELECT s."id", c."status",
    COALESCE(
      GREATEST(s."scheduled_at", COALESCE(c."sent_at", c."scheduled_at") + s."delay_days" * interval '1 day'),
      CASE WHEN c."status" = 'sending' THEN now() + s."delay_days" * interval '1 day' END
    ) AS "due",
    EXISTS (SELECT 1 FROM "crm_campaign_sends" x WHERE x."step_id" = s."id" AND x."sent_at" > c."sent_at") AS "ran"
  FROM "crm_campaign_steps" s
  JOIN "crm_campaigns" c ON c."id" = s."campaign_id"
  WHERE s."order" > 0 AND c."deletedAt" IS NULL AND c."status" IN ('sending', 'sent', 'no_recipients')
) AS d
WHERE st."id" = d."id" AND st."sent_at" IS NULL
  AND (st."scheduled_at" IS NOT NULL OR d."due" > now() OR d."status" = 'sending');
