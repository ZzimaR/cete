# Memory

[简体中文](memory.md) · [User guide](guide.en.md) · [Memory](memory.en.md) · [Assignment and review](delivery.en.md) · [Folders and permissions](workspace.en.md)

How memories are saved, when they are used and how to correct them. For everyday use, start with the [user guide](guide.en.md#4-check-which-memories-reached-a-reply).

[Saving and using](#saving-and-using) · [Project handover](#revisit-reviewed-work) · [Cete Coda](#cete-coda) · [Semantic recall](#semantic-recall-and-retention) · [Lessons](#review-lessons-in-the-memory-page)

## Saving and using

Open **Memory** on the agent page. The switch controls the standing instructions you write. You can save the text while the switch is off. Agent experience is retrieved separately when relevant. Under **Room memory**, edit shared notes and choose whether members can use their own agent memory. Turning this off preserves room notes and shared records. DM-only records stay out of rooms.

Choose how Cete remembers room conversations under **More → Memory → ⋯ → Memory settings**.

| Saving mode | Room agreements | Recall public, reviewed deliveries |
| --- | --- | --- |
| Recall on this device (default on new installations) | Explicit “Remember …” or “Forget …” requests can propose adding or archiving notes for your approval. | Works with the background model off |
| Learn from conversations with a model | With the background model enabled, Cete saves clear agreements verbatim and proposes choices, corrections and exceptions for approval. In a Chinese conversation, reply “就用第二种吧” (use the second option) to the member who just listed numbered options. | Requires the background model to be enabled |
| I save things myself | Choose **Save as memory** below a message. Previously saved agreements remain available. | Off |

Content changes and proposed archives put the old record on hold. Confirming applies the change and dismissing restores the original. These actions take effect immediately. Use **Save** for notes and switches.

Background workers and reviewers independently retrieve memories using the task objective, guidance, user answers and review criteria. They can check the same confirmed room rules while keeping their own agent experience separate. Reviewers still need to verify deliverables and files.

Choose **Save as memory** on a room message. Keep the room scope and decision type to add an optional rationale and conditions for reconsideration. For example, pause a study because all samples passed and revisit if new independent failures appear. These notes are saved and edited with the decision. Current instructions take precedence. Old decisions cannot grant permissions or schedule reminders.

Room review details show the count of common room memories when available. Matching uses record IDs, not versions. Private agent records are excluded. No notice does not imply independence, and loading a record does not prove use.

## Memories for one project

A room decision saved from a project session applies to that project only and does not follow the room into other projects. Preferences still apply to the whole room. **DM-only** memories work the same way.

- When you confirm a suggestion or save a memory yourself, clear **Use only in the project …** to use it in every project.
- When editing a memory, change its reach under **Projects**. Memories saved before the upgrade still apply to every project.
- If a new decision in a project differs from an older one for the whole room, it is saved separately and the older one is left alone. Inside the project, the project's own decision wins.

### Revisit reviewed work

Suppose one member compared export methods and a second member accepted the results. Open another session in the **same room and project** and ask a third member, “Why did we choose chunked exports for Aurora? Which task measured memory use?” Expand the sources under the reply for the task ID and acceptance date. Use the ID to check the original delivery and review. Recheck the current files and inputs before using an old measurement.

Coda can quote up to two relevant public deliveries from the last 48 references and marks them **Verify first**. It stores local references and checksums. A long delivery contributes only its visible excerpt. The selected member receives the excerpt in context. The lookup needs no extra model call.

- **Which work qualifies?** A background task started from a public text request becomes eligible once another member accepts it and the result appears in the room. Coda skips requests with attachments, quoted messages, forwarded DMs, confidentiality instructions or one-off restrictions. Room discussion alone cannot establish an accepted result.
- **Who can use it?** Without a project, references stay in the original session. Clean sessions and disabling agent memory in the room turn off project handover. Private consultations, independent reviews, read-only checks and [guided studio reports](studios.en.md) do not receive these references. Parallel workers can recall earlier deliveries. To share results from the same run, specify the prerequisite task.
- **How do I correct or withdraw a delivery?** With project handover enabled, send `Forget task-…` or `Correction: task-… new information` as plain text with the actual ID in the same room and project. You can also paste the complete public delivery text after “Forget”. The old reference retires immediately. The original task and chat remain intact. Save a lasting replacement decision separately as room memory.
- **What if I only name the topic?** For example, “Correction: Aurora timings were wrong.” Coda puts the matching results on hold. To clarify, specify the task ID using the format above. Coda then withdraws that reference and releases the others from the same hold.
- **Why did a reference disappear?** Coda stops using it if the original request, public delivery or required supporting check disappears, the source session is archived, the author, reviewer or supporting member leaves, or a decision behind the work changes. Later replies and results that rely on that reference also lose their standing as evidence.

## Cete Coda

![Cete Coda local recall and reminder settings](screenshots/en/coda-settings.png)

Open **More → Memory → ⋯ → Memory settings**. New installations enable **Recall on this device**. Cete Coda finds Chinese and English names, keywords and codes on this device without extra setup. Upgrades keep your saving and background model settings. Ordinary statements need no special wording. **Searchable in this chat** means you can ask about them here. To save a separate note, try “Remember my lighthouse reference LW994.” Look for **Saved to memory** below the chat. You can edit, archive or delete the entry in Memory.

After you enable local recall, Coda keeps up to 2,048 recent references per direct chat session and project. It records the location and checksum of short statements and verifies the originals on recall. Ordinary references have no separate copy in Memory. Say “Forget” followed by the original statement to withdraw it. No confirmation or background chat model is needed. Chinese, English and mixed input are supported. Your selected chat model still receives permitted evidence with the prompt and generates the answer. Choose **I save things myself** to stop automatic writes. Learning with a model uses background model quota.

- **Check sources.** Expand the references below a reply and choose **View original**. Dates indicate when the message was sent. Agent, session, project and room permissions still apply. Clean sessions omit long-term memory. “Use only this message” also excludes recent conversation.
- **Correct or withdraw.** Try “Project Iris deadline is June 2; Project Iris owner is Lin.” Then send “Correction: Project Iris deadline is June 9.” A clear match hides only the outdated date. Try “Forget Project Iris owner” to retract a field. Several possible matches go on hold for confirmation. Check Memory if nothing matches. Deleting a memory leaves the original chat intact.
- **Reminders.** Enable **Mention today's plans while chatting** separately. Try “Remind me today to collect the parcel.” Reminders use the local day and appear during pauses. Use scheduled tasks for exact times.

To roll back the reader, exit fully, set `CETE_CODA=0` and restart. Saving settings, records and withdrawal protections remain in place. Remove the variable and restart to restore Coda.

## Semantic recall and retention

**Settings → Memory → Advanced** includes a **Semantic recall** switch, disabled by default. When keyword results are weak, the background model can select relevant excerpts visible to the current agent. This can add one model request per context, increasing latency and usage. Disabling the background model also disables semantic recall. Workers and reviewers retrieve independently. The submission itself is excluded from review queries. Open the sources line below a reply to see semantic matches.

- Memories are kept indefinitely by default. Choose a fixed end date or an inactivity period when creating or editing one. Loading an entry into context or finding it through the agent search tool renews an inactivity period. Browsing the list does not. Pinned records also respect expiry.
- In **Memory → Filter → Expired**, review the content and retention settings before saving to reactivate a memory. Expiry and archiving stop recall. Existing chats, tasks and reviews remain intact.
- Open **⋯ → Details → Revision history** on an updated memory to inspect up to five previous versions. **Edit from this version** fills the editor for review before saving. Historical text does not participate in automatic recall. Changing visibility or permanently deleting the memory clears its versions.

## Review lessons in the Memory page

Memories are grouped by where they are used, such as “Used in every conversation”, or a session marked “Only in this session”. Point at a memory to view its original message, pin it or edit it. Other actions are under **⋯**. Search by keyword, or pick one agent or room. **Filter** covers memories that need review, archived and expired ones, lessons, and types. A notice above the list appears when something needs your review. Paused recall and conflicting judgments are noted under the entry. **⋯ → Details** shows default guidance, last use and any review evidence, feedback or revisions.

**Automatic organization** checks recent memories in one audience after room conversations and background tasks. With a background model enabled and memory writes not set to manual, changes to the selected versions can trigger model calls and consume quota (ordinary chats under local mode do not trigger scans). Manual mode or disabling the background model stops new scans. Review results in the Memory page.

- **Suggested summary** lets you inspect sources, edit the draft, accept or dismiss. Even in “Learn from conversations with a model” mode, summaries require confirmation. Check defaults, exceptions, numbers and scope.
- **Possible conflict** pauses automatic recall of disputed records and identical copies for the same audience. Expand originals to edit or archive outdated notes. Choose **Keep both** for a false alarm. The system preserves all originals.
- **Review evidence** comes from subsequent independently reviewed tasks. Workers can use a summary while reviewers check the originals available to them. Matching evidence from a first-pass acceptance supports the summary. A return or pause with matching evidence suspends it and restores eligible originals. Inspect the review, ungroup and consolidate again as needed. Evidence for a single delivery cannot establish that a rule applies universally.

**Judgment feedback** helps a member learn when a memory was misapplied. Enable semantic recall and a background model, with memory writes set to local recall or model learning (not manual).

- Open the sources line below a reply and choose **Report misuse**. **Undo report** immediately retracts that report alone. A single report or return excludes the record on matching requests for 24 hours, then prompts verification. A different phrasing only prompts verification. DMs, room chat, background work and independent review use separate judgments.
- **Judgment feedback** groups outcomes by member and request. Repeated identical verdicts by one reviewer count once for the same version and request. Reuse based on feedback requires support from at least two distinct reviewers and no contradictory evidence. Legacy votes without reviewer attribution remain visible but cannot establish independent support.
- **Conflicting judgments** indicate support and opposing feedback for the same request. Cete withholds the disputed record and looks to current material, referenced tasks, dependencies or a fresh answer. Two distinct returns also keep the record withheld until evidence expires, the record changes or feedback is reset. Feedback alone cannot rewrite the original.
- A review counts when the independent reviewer clearly supports or challenges a delivery and the evidence points to one record. Reviewers do not inherit worker feedback. Global preferences, portable agent memories and consolidated summaries are excluded from this learning.
- When a background question is linked to a single missing source, you can choose **For identical tasks without evidence, report the gap without asking again**. It is off by default. This applies only to that member and task in the current conversation. Your reply does not become the next answer. Changed inputs may require fresh clarification.
- **Judgment feedback** in the Memory page aggregates up to 32 recent events over 30 days for the current version. **Reset feedback** clears the feedback of all members for that version while preserving the original and review history. Editing, archiving or deleting invalidates prior feedback.
- The running process can reuse valid classifications and nonempty semantic matches for identical inputs and visible candidates for up to ten minutes. The cache stores fingerprints, candidate indices and labels only. Resetting feedback leaves chat and task history intact.

The sources line below a reply lists the memories it used. **Details** on the Memory page shows the default guidance. Each turn also considers whether the question concerns the past or present and what new evidence is available.

- **Can use directly** covers applicable agreements, corroborated practices and historical records for a retrospective query. Current instructions and answers take precedence.
- **Verify first** applies to exceptions, excerpts and observations that cannot establish current conditions. Read-only inspections use visible originals for summaries without independent support. Reviewers always check originals within their own scope.
- **Needs your input** flags a possible gap. A chat can ask directly. A background task that supports questions can pause for your answer. Only essential gaps without other evidence warrant a question. Read-only tasks and tasks without permission to ask should report the gap. Check the task panel for actual pending questions.

With semantic recall and background models enabled, a turn with facts or summaries may use one additional metered model call to judge applicability. Timeouts, disabled models and invalid output leave verification guidance in place. Excluded records have no preview and automatic recall does not renew them. Judgments are fallible. Check sources before important decisions.

**Consolidate memories** appears under **⋯** at the top of the Memory page when at least two eligible notes share an audience. Select 2–6 shared notes in one room, private notes for one agent, or lessons for one member in one room. Use active, unpinned notes without pending changes. Global preferences and portable agent memories stay separate.

- Write one line or select **Generate draft** to send the selected text to the configured background model. Check applicability, quantities, restrictions and negations before selecting **Confirm summary**. Resolve conflicting actions for the same condition first. Cete attaches structured exceptions verbatim.
- When all sources are visible retrieval candidates, the summary and exceptions share one slot. A partial match uses the original notes. If the complete rule exceeds the remaining budget, it is skipped. Summaries neither add review credit nor renew the originals.
- Expand a summary to inspect sources and revisions. **Ungroup** keeps the originals. Editing, pinning, archiving or deleting any source ungroups the notes. Expiration or a pending change suspends the summary.
- Automatic recall gives identical text with the same audience one slot and lowers the priority of similar passages. Explicit search still returns individual records.

**Defaults and exceptions** belong to one lesson. Edit the lesson and select **Add exception**. Enter the condition and the alternative action. A lesson supports up to six exceptions. Edit the existing row to change an action under the same condition. Removing an exception leaves the default intact. Revision history can reopen a complete version in the editor.

When a correction or review specifies a lasting exception, Cete can propose a change that preserves the original rule. Check the subject, conditions, negation and action before approving. Dismissing a proposal restores the original lesson. One-off instructions should stay temporary. The model interprets conditions by meaning, so clarify ambiguous cases. A worker's task lessons stay limited to that worker in the original room.

**Supporting reviews** count later tasks where the worker loaded this version in full, a different member accepted the first submission, and a specific detail appeared in the lesson, delivery and review. Loading alone, generic approvals and rework do not count. Each task counts once, up to the latest 32 per version. A textual match cannot establish that the rule is correct.

Support raises the priority of relevant lessons within their existing scope. Each observation loses half its weight every 60 days. Turning off agent memory leaves shared room rules available. Editing the text, archiving or reactivating an expired lesson clears old support. Opening an earlier version for editing only changes the record when you save it.

Open **Memory → Filter → Lessons** to see rules learned from corrections, returned work and accepted revisions. **⋯ → Details → View source** expands the task and review timeline. If the original task is deleted, you can still edit, archive or delete its lessons. Check the room, agent and visibility before approving a suggestion.

- Corrections to shared rules in a room stay in that room. Corrections in DMs stay in the agent’s DMs. Manual mode and disabled background extraction prevent automatic learning.
- Corrections to a room task, reviewer feedback and lessons from revisions apply only to the original worker in that room. With the background model on, both **Recall on this device** and **Learn from conversations with a model** can use model quota to extract task lessons. A pause for missing evidence alone does not count as rework. Disabling agent memory for the room prevents these task lessons from being extracted or recalled. A member who leaves the room can no longer participate in its tasks.
- Lessons from user corrections, failed reviews and accepted revisions require approval even in “Learn from conversations with a model” mode. The agent memory save tool also proposes suggestions on correction turns and in background tasks. Check the source and confirm or dismiss. Manual mode is unchanged. Extraction runs in the background, so an immediate follow-up may start before a lesson is ready.
- Lessons remind agents what to check. Current user requests take priority and reviewers still need evidence from this delivery. Review suggestions for lasting relevance before accepting.
