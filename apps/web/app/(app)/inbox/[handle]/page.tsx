import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { api } from '@/lib/api';
import { requireSession } from '../../settings/crm/store';
import {
  AssignForm,
  FollowUpActions,
  FollowUpForm,
  MarkRead,
  NoteForm,
  ReplyBox,
  SavedReplyForm,
  StateControls,
} from '../thread-controls';
import { statusLabel } from '@/lib/status-labels';

export const dynamic = 'force-dynamic';

const STATE_LABEL: Record<string, string> = { open: 'مفتوحة', pending: 'معلّقة', closed: 'مغلقة' };
const STATE_TONE: Record<string, 'approved' | 'pending' | 'neutral'> = {
  open: 'approved',
  pending: 'pending',
  closed: 'neutral',
};

function when(value: string | null): string {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString('ar-EG-u-nu-latn', {
    timeZone: 'Africa/Cairo',
    dateStyle: 'short',
    timeStyle: 'short',
  });
}

export default async function InboxThreadPage({ params }: { params: Promise<{ handle: string }> }) {
  await requireSession();
  const { handle } = await params;
  const thread = await api.inboxThread(handle);

  if (!thread) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>المحادثة غير متاحة</CardTitle>
        </CardHeader>
        <CardContent className="text-[12px] text-[color:var(--color-muted)]">
          تعذّرت قراءة المحادثة من الـAPI. إما أن الجلسة انتهت أو أن الرقم غير معروف لهذا الحساب.
          <a href="/inbox" className="ms-2 underline">
            رجوع إلى القائمة
          </a>
        </CardContent>
      </Card>
    );
  }

  const score = await api.scorePanel(thread.conversation.handle);
  const lastTouch = thread.attribution.lastTouch;

  return (
    <div className="flex flex-col gap-4">
      <MarkRead handle={thread.conversation.handle} />

      <Card>
        <CardHeader>
          <CardTitle>درجة الاهتمام</CardTitle>
          <div className="flex items-center gap-2">
            {score ? (
              <>
                <Badge tone={score.band === 'hot' ? 'approved' : score.band === 'warm' ? 'pending' : 'neutral'}>
                  {score.score ?? 0}
                </Badge>
                <span className="text-[11px] text-[color:var(--color-muted)]">
                  {score.band === 'hot' ? 'ساخن' : score.band === 'warm' ? 'دافئ' : score.band === 'cold' ? 'بارد' : 'غير معروف'}
                </span>
              </>
            ) : (
              <span className="text-[11px] text-[color:var(--color-muted)]">لم تُحسب بعد</span>
            )}
          </div>
        </CardHeader>
        <CardContent className="grid gap-3 text-[12px] md:grid-cols-2">
          <div>
            <p className="mb-1 text-[11px] text-[color:var(--color-muted)]">ما يُحتسب ({score?.counted.length ?? 0})</p>
            {score && score.counted.length > 0 ? (
              <ul className="flex flex-col gap-1">
                {score.counted.map((event, index) => (
                  <li key={index} className="flex items-center justify-between gap-2">
                    <span>
                      {event.rule} <span className="text-[10px] text-[color:var(--color-muted)]">({event.source})</span>
                    </span>
                    <span className="tabular">{event.points > 0 ? `+${event.points}` : event.points}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-[11px] text-[color:var(--color-muted)]">لا أحداث محسوبة لهذا الرقم بعد.</p>
            )}
          </div>
          <div>
            <p className="mb-1 text-[11px] text-[color:var(--color-muted)]">ما لا يُحتسب، ولماذا ({score?.notCounted.length ?? 0})</p>
            {score && score.notCounted.length > 0 ? (
              <ul className="flex flex-col gap-1">
                {score.notCounted.map((event, index) => (
                  <li key={index} className="flex items-center justify-between gap-2">
                    <span>
                      {event.rule} <span className="text-[10px] text-[color:var(--color-muted)]">({event.source})</span>
                    </span>
                    <span className="text-[10px] text-[color:var(--color-danger)]">{event.reason}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-[11px] text-[color:var(--color-muted)]">لا شيء مرفوض لهذا الرقم.</p>
            )}
          </div>
        </CardContent>
      </Card>


      <Card>
        <CardHeader>
          <CardTitle>
            {thread.contact?.name ?? thread.conversation.contactName ?? `+${thread.conversation.handle}`}
          </CardTitle>
          <div className="flex items-center gap-2">
            <Badge tone={STATE_TONE[thread.conversation.state] ?? 'neutral'}>
              {STATE_LABEL[thread.conversation.state] ?? statusLabel(thread.conversation.state)}
            </Badge>
            {thread.contact ? <Badge tone="neutral">{thread.contact.stage}</Badge> : <Badge tone="rejected">غير موجود في الـCRM</Badge>}
          </div>
        </CardHeader>
        <CardContent className="grid gap-3 text-[12px] md:grid-cols-4">
          <div>
            <p className="text-[11px] text-[color:var(--color-muted)]">الرقم</p>
            <p className="tabular text-[12px]">{thread.contact?.phone ?? `+${thread.conversation.handle}`}</p>
          </div>
          <div>
            <p className="text-[11px] text-[color:var(--color-muted)]">عميل الـCRM</p>
            <p className="text-[12px]">{thread.contact ? thread.contact.id.slice(0, 8) : '—'}</p>
          </div>
          <div>
            <p className="text-[11px] text-[color:var(--color-muted)]">المسؤول</p>
            <p className="text-[12px]">{thread.conversation.assignee ? thread.conversation.assignee.replace('user:', '') : 'غير مسندة'}</p>
          </div>
          <div>
            <p className="text-[11px] text-[color:var(--color-muted)]">نافذة الـ24 ساعة</p>
            <p className={`text-[12px] ${thread.window.open ? '' : 'text-[color:var(--color-warn)]'}`}>
              {thread.window.open ? `مفتوحة حتى ${when(thread.window.closesAtIso)}` : 'مغلقة — القالب فقط'}
            </p>
          </div>
        </CardContent>
      </Card>

      <div className="grid gap-4 lg:grid-cols-[1.6fr_1fr]">
        <Card>
          <CardHeader>
            <CardTitle>الرسائل ({thread.messages.length})</CardTitle>
            <span className="text-[11px] text-[color:var(--color-muted)]">من سجل واتساب الرسمي</span>
          </CardHeader>
          <CardContent className="flex max-h-[520px] flex-col gap-2 overflow-y-auto">
            {thread.messages.length === 0 ? (
              <p className="text-[12px] text-[color:var(--color-muted)]">لا رسائل محفوظة لهذا الرقم بعد.</p>
            ) : null}
            {thread.messages.map((message) => {
              const inbound = message.direction === 'inbound';
              return (
                <div key={message.id} className={`flex ${inbound ? 'justify-start' : 'justify-end'}`}>
                  <div
                    className={`max-w-[80%] rounded-[10px] border px-3 py-2 text-[12px] ${
                      inbound
                        ? 'border-[color:var(--color-line)] bg-[color:var(--color-surface-2)]'
                        : 'border-[color:var(--color-accent)]/40 bg-[color:var(--color-surface)]'
                    }`}
                  >
                    <p className="whitespace-pre-wrap">{message.body ?? `[${message.type}]`}</p>
                    {message.media?.link ? (
                      message.media.mimeType?.startsWith('image/') ? (
                        <img
                          src={message.media.link}
                          alt={message.media.filename ?? 'مرفق'}
                          className="mt-2 max-h-48 rounded-[8px] border border-[color:var(--color-line)]"
                        />
                      ) : (
                        <a
                          href={message.media.link}
                          className="mt-1 block text-[11px] underline"
                          target="_blank"
                          rel="noreferrer"
                        >
                          مرفق: {message.media.filename ?? message.media.mimeType ?? 'ملف'}
                        </a>
                      )
                    ) : null}
                    <p className="mt-1 text-[10px] text-[color:var(--color-muted)]">
                      {when(message.createdAt)}
                      {inbound ? ' · وارد' : ` · صادر · ${statusLabel(message.status)}`}
                      {message.templateName ? ` · قالب: ${message.templateName}` : ''}
                    </p>
                    {message.errorMessage ? (
                      <p className="mt-1 text-[10px] text-[color:var(--color-danger)]">{message.errorMessage}</p>
                    ) : null}
                  </div>
                </div>
              );
            })}
          </CardContent>
          <CardContent className="border-t border-[color:var(--color-line)]">
            <ReplyBox
              handle={thread.conversation.handle}
              windowOpen={thread.window.open}
              windowReason={thread.window.reason}
              savedReplies={thread.savedReplies}
            />
          </CardContent>
        </Card>

        <div className="flex flex-col gap-4">
          <Card>
            <CardHeader>
              <CardTitle>من أين جاء الليد</CardTitle>
              {lastTouch?.known ? <Badge tone="approved">معروف</Badge> : <Badge tone="neutral">غير معروف</Badge>}
            </CardHeader>
            <CardContent className="grid gap-2 text-[12px]">
              {lastTouch ? (
                lastTouch.ad ? (
                  <>
                    <p>
                      <span className="text-[11px] text-[color:var(--color-muted)]">الحملة: </span>
                      {lastTouch.ad.campaignName}
                    </p>
                    <p>
                      <span className="text-[11px] text-[color:var(--color-muted)]">المجموعة الإعلانية: </span>
                      {lastTouch.ad.adGroupName}
                    </p>
                    <p>
                      <span className="text-[11px] text-[color:var(--color-muted)]">الإعلان: </span>
                      {lastTouch.ad.adName}
                    </p>
                  </>
                ) : (
                  <p className="text-[color:var(--color-warn)]">{lastTouch.reason ?? 'الإحالة لا تحمل إعلاناً معروفاً'}</p>
                )
              ) : (
                <p className="text-[color:var(--color-muted)]">
                  لم تصل إحالة إعلان مع هذه المحادثة. تُسجّل الإحالة عندما يفتح العميل واتساب من إعلان
                  (referral + ctwa_clid)، ولا نخمّن مصدراً بدلاً منها.
                </p>
              )}
              {lastTouch?.sourceUrl ? (
                <p className="break-all text-[10px] text-[color:var(--color-muted)]">المصدر: {lastTouch.sourceUrl}</p>
              ) : null}
              {lastTouch?.ctwaClid ? (
                <p className="break-all text-[10px] text-[color:var(--color-muted)]">ctwa_clid: {lastTouch.ctwaClid}</p>
              ) : null}
              {thread.attribution.events.length > 0 ? (
                <div className="mt-1 border-t border-[color:var(--color-line)] pt-2 text-[10px] text-[color:var(--color-muted)]">
                  إحالات مسجّلة: {thread.attribution.events.length} — الأحدث أولاً، والأول والأخير مُعلّمان في السجل
                </div>
              ) : null}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>المحادثة</CardTitle>
            </CardHeader>
            <CardContent className="grid gap-3">
              <StateControls handle={thread.conversation.handle} state={thread.conversation.state} />
              <AssignForm
                handle={thread.conversation.handle}
                assignee={thread.conversation.assignee}
                assignees={thread.assignees}
              />
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>متابعات ({thread.followUps.filter((item) => item.status === 'open').length} مفتوحة)</CardTitle>
            </CardHeader>
            <CardContent className="grid gap-2 text-[12px]">
              {thread.followUps.length === 0 ? (
                <p className="text-[11px] text-[color:var(--color-muted)]">لا متابعات.</p>
              ) : null}
              {thread.followUps.map((item) => (
                <div key={item.id} className="flex items-center justify-between gap-2 border-b border-[color:var(--color-line)] pb-2">
                  <div>
                    <p>{when(item.dueAt)}</p>
                    <p className="text-[10px] text-[color:var(--color-muted)]">
                      {item.assignee.replace('user:', '')} · {statusLabel(item.status)}
                      {item.note ? ` · ${item.note}` : ''}
                    </p>
                  </div>
                  {item.status === 'open' ? <FollowUpActions handle={thread.conversation.handle} id={item.id} /> : null}
                </div>
              ))}
              <FollowUpForm handle={thread.conversation.handle} assignee={thread.conversation.assignee} />
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>ردود جاهزة ({thread.savedReplies.length})</CardTitle>
              <span className="text-[11px] text-[color:var(--color-muted)]">
                تُكتب مرة واحدة وتُختار من صندوق الرد بدل كتابتها كل مرة
              </span>
            </CardHeader>
            <CardContent className="grid gap-2 text-[12px]">
              <SavedReplyForm />
              {thread.savedReplies.map((reply) => (
                <div key={reply.id} className="border-t border-[color:var(--color-line)] pt-2">
                  <p className="font-medium">{reply.title}</p>
                  <p className="whitespace-pre-wrap text-[11px] text-[color:var(--color-muted)]">{reply.body}</p>
                </div>
              ))}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>ملاحظات داخلية ({thread.notes.length})</CardTitle>
            </CardHeader>
            <CardContent className="grid gap-2 text-[12px]">
              <NoteForm handle={thread.conversation.handle} />
              {thread.notes.map((note) => (
                <div key={note.id} className="border-t border-[color:var(--color-line)] pt-2">
                  <p className="whitespace-pre-wrap">{note.body}</p>
                  <p className="text-[10px] text-[color:var(--color-muted)]">
                    {note.author.replace('user:', '')} · {when(note.createdAt)}
                  </p>
                </div>
              ))}
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
