-- How many instructors were recruited from each Meta recruitment campaign.
-- Entered by hand on the campaigns page; feeds "leads per hire" and "ad days per hire".
create table if not exists ad_campaign_hires (
  campaign_id text primary key,          -- Meta campaign id
  hires integer not null default 0 check (hires >= 0),
  updated_at timestamptz not null default now()
);

-- Read/written only through the service-role client (owner-only page).
alter table ad_campaign_hires enable row level security;
