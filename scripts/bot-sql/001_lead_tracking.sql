-- WhatsApp bot database (whatsapp-bot, Ireland). Run once in the SQL Editor.
--
-- Recruitment leads were worked out from scratch on every page load, by reading
-- every business message since the campaign started. From now on each chat
-- keeps what is needed, updated by a trigger as each message is saved:
--   lead_ad      the chat is an ad lead (Meta's greeting, or a brand-new chat
--                whose first message asks for details)
--   last_in_at   their last real message (not a reaction / deletion)
--   last_out_at  our last real message
-- The page then reads a few chat rows instead of thousands of messages.

alter table public.chats
  add column if not exists lead_ad boolean not null default false,
  add column if not exists last_in_at timestamptz,
  add column if not exists last_out_at timestamptz;

create or replace function public.chats_track_message() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.account_id <> 'business' or new.chat_jid like '%@g.us' then
    return new;
  end if;

  -- Who wrote last. Reactions, system notes and deletions answer no one.
  if new.kind not in ('other', 'deleted') then
    if new.from_me then
      update chats set last_out_at = greatest(last_out_at, new.sent_at)
       where account_id = new.account_id and jid = new.chat_jid;
    else
      update chats set last_in_at = greatest(last_in_at, new.sent_at)
       where account_id = new.account_id and jid = new.chat_jid;
    end if;
  end if;

  -- Ad lead: Meta's click-to-WhatsApp greeting in any language seen so far,
  -- or "send me details" as the very first message of a new chat.
  if not new.from_me and new.body is not null and new.sent_at >= '2026-11-28T00:00:00+02:00' and (
       new.body ~* '(מידע נוסף על זה|more info on this|узнать об этом|mais informa[cç][õo]es sobre isso|más información sobre esto|plus d.informations)'
       or (new.body ~* '(פרטים|מידע|\minfo|details|подробн)'
           and not exists (select 1 from messages p
                            where p.account_id = new.account_id and p.chat_jid = new.chat_jid and p.sent_at < new.sent_at))
     ) then
    update chats set lead_ad = true
     where account_id = new.account_id and jid = new.chat_jid and not lead_ad;
  end if;

  return new;
end $$;

drop trigger if exists messages_track_chat on public.messages;
create trigger messages_track_chat
  after insert or update of kind, body, sent_at on public.messages
  for each row execute function public.chats_track_message();

-- One-time fill for the chats that exist today.
with m as (
  select chat_jid,
         max(sent_at) filter (where not from_me) as last_in,
         max(sent_at) filter (where from_me) as last_out
    from messages
   where account_id = 'business' and chat_jid not like '%@g.us' and kind not in ('other', 'deleted')
   group by chat_jid
)
update chats c
   set last_in_at = m.last_in, last_out_at = m.last_out
  from m
 where c.account_id = 'business' and c.jid = m.chat_jid;

update chats c
   set lead_ad = true
 where c.account_id = 'business' and not c.is_group and (
   exists (select 1 from messages m
            where m.account_id = 'business' and m.chat_jid = c.jid and not m.from_me
              and m.sent_at >= '2026-11-28T00:00:00+02:00'
              and m.body ~* '(מידע נוסף על זה|more info on this|узнать об этом|mais informa[cç][õo]es sobre isso|más información sobre esto|plus d.informations)')
   or exists (select 1 from messages m
               where m.account_id = 'business' and m.chat_jid = c.jid and not m.from_me
                 and m.sent_at >= '2026-11-28T00:00:00+02:00'
                 and m.body ~* '(פרטים|מידע|\minfo|details|подробн)'
                 and not exists (select 1 from messages p
                                  where p.account_id = 'business' and p.chat_jid = c.jid and p.sent_at < m.sent_at))
 );

-- The lead list reads by these.
create index if not exists chats_business_leads on public.chats (account_id) where lead_ad or contact_role = 'candidate';
