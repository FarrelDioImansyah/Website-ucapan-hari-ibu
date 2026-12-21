# Unity projection queue

There is no separate application server in this flow:

- The web form inserts `nama`, `pesan`, and selected `karakter_id` (`1..4`) with default `queue_status = 'pending'` using the Supabase anon/publishable key.
- An admin moderates incoming messages at `/admin/` (password verified by Supabase RPC). Approving (ACC) sets `queue_status = 'queued'`; rejecting sets `queue_status = 'rejected'`.
- Unity polls `hari_ibu_messages` directly through Supabase REST every two seconds (`queue_status=eq.queued`) using the Project URL and the same anon/publishable key; it does not use Supabase Realtime.
- Unity keeps the FIFO queue and display timer locally, then sends its rendered output to the mapping software through Spout.

Run `schema.sql` in the Supabase SQL Editor. The anon role can insert `nama`, `pesan`, and `karakter_id` (as `pending`), and read `id`, `nama`, `pesan`, `karakter_id`, and `created_at` only for rows whose `queue_status` is `queued` (approved). Pending and rejected rows are only accessible through the password-protected admin RPC functions. Unity does not update database queue status; queue assignments and display timing exist only in the running Unity instance.

> Note for Unity polling: Because admin may approve an older `pending` message after a newer one has already been approved, track displayed message IDs in Unity (or filter by `moderated_at`) rather than assuming approved `id` values always arrive in strictly ascending order.

Set the Project URL and anon/publishable key in the Unity `SupabaseMessagePoller` Inspector. Never use the `service_role` key in the website or Unity.

## Unity queue behavior

1. By default, Unity skips rows already in Supabase at startup, then polls for newer rows ordered by `id`. Set `skipExistingMessagesOnStart` to `false` to replay the existing queued rows. Queue progress is not persisted across Unity restarts.
2. Fill the first available character slots from the queue. A partial set remains visible while waiting for more messages.
3. Start the 30-second timer only after all four bubbles are visible.
4. When the timer expires, keep the current bubbles if there are no waiting messages. If new messages are waiting, fade the current four out and fill the slots from the FIFO queue. A partial replacement remains visible until the next batch can fill.
5. Supabase REST carries message data; Spout carries the rendered visuals to the projection mapping software.
