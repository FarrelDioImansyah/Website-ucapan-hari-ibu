# Unity projection queue

There is no separate application server in this flow:

- The web form checks **only `pesan`** (exempting `nama`) with `indonesian-badwords` (`expandedDictionary` + `defaultAllowPhrases`, `src/moderation.js`) plus `>= 3`-letter bad-word prefix detection (e.g. `anj`, `kont`, `gbl`, `knt`, including leetspeak) before inserting `nama`, `pesan`, and `karakter_id` (`1..4`):
  - No auto-ACC: every clean message enters Admin review with default `queue_status = 'pending'`.
  - Any bad word or `>= 3`-letter prefix leaning toward a bad word in `pesan`: automatically dropped before database insert.
- An admin moderates `pending` messages (and can revoke/restore approved or rejected ones) at `/admin/` (password verified by Supabase RPC). Approving (ACC) sets `queue_status = 'queued'`; rejecting sets `queue_status = 'rejected'`.
- Unity polls `hari_ibu_messages` directly through Supabase REST every two seconds (`queue_status=eq.queued`) using the Project URL and the same anon/publishable key; it does not use Supabase Realtime.
- Unity keeps the FIFO queue and display timer locally, then sends its rendered output to the mapping software through Spout.

Run `schema.sql` in the Supabase SQL Editor. The anon role can insert `nama`, `pesan`, and `karakter_id` (as `pending`), and read rows whose `queue_status` is `queued` (approved), including filtering by `queue_status` and `moderated_at`. Pending and rejected rows are hidden by RLS and only accessible through the password-protected admin RPC functions. Unity does not update database queue status; queue assignments and display timing exist only in the running Unity instance.

> Note for Unity polling:
> - Because admin may approve an older `pending` message after a newer one has already been approved, track displayed message IDs in Unity (or filter by `moderated_at`) rather than assuming approved `id` values always arrive in strictly ascending order.
> - To support **"Tarik dari Layar"** (admin revoking a `queued` message back to `rejected`), on each poll check that currently displayed/queued message IDs still exist in `queue_status=eq.queued` (e.g. `GET /rest/v1/hari_ibu_messages?select=id&queue_status=eq.queued&id=in.(id1,id2,id3,id4)` or compare against the polled `queued` ID set). Remove/fade out any active message whose ID is no longer returned, and replace it with the next waiting message in that slot's queue.
> - To support **"Tampilkan"** (admin picking a specific `queued` message to display/replay when quiet), poll for rows with a newer `display_requested_at`: `GET /rest/v1/hari_ibu_messages?select=id,nama,pesan,karakter_id,display_requested_at&queue_status=eq.queued&display_requested_at=gt.<lastSeenIso>&order=display_requested_at.asc`, and immediately display/prioritize them in the matching character slot.

Set the Project URL and anon/publishable key in the Unity `SupabaseMessagePoller` Inspector. Never use the `service_role` key in the website or Unity.

## Unity queue behavior

1. By default, Unity skips rows already in Supabase at startup, then polls for newer rows ordered by `id`. Set `skipExistingMessagesOnStart` to `false` to replay the existing queued rows. Queue progress is not persisted across Unity restarts.
2. Fill the first available character slots from the queue. A partial set remains visible while waiting for more messages.
3. Start the 30-second timer only after all four bubbles are visible.
4. When the timer expires, keep the current bubbles if there are no waiting messages. If new messages are waiting, fade the current four out and fill the slots from the FIFO queue. A partial replacement remains visible until the next batch can fill.
5. Supabase REST carries message data; Spout carries the rendered visuals to the projection mapping software.

## Projection settings (`public.projection_settings`)

Row `id = 1` stores runtime display controls editable from `/admin/` (via password-protected RPCs `admin_get_projection_settings` and `admin_update_projection_settings`, never open `UPDATE` to `anon`):

| Column | Default | Allowed Range | Meaning |
| --- | --- | --- | --- |
| `batch_duration_seconds` | `30` | `1..600` | Display duration in seconds |
| `spawn_interval_seconds` | `2` | `0..30` | Interval between transitions in seconds |
| `text_stroke_px` | `1.5` | `0..9` | Text outline thickness in px (`0` disables stroke) |
| `font_scale` | `1.0` | `0.5..2.0` | Font size multiplier (`1.0` = normal) |

Unity (`anon` role) has column-level `SELECT` access on `id = 1` only.
