import type { EmployeeDefinition } from './types';

/**
 * The staff. A definition is data, not code: role, instructions, the tools it
 * may touch, its schedule, its budget. Adding an employee is adding an entry
 * here, and the worker picks it up on the next boot.
 *
 * The demo account is the seeded tenant; an employee can be pointed at another
 * account by passing adAccountId in its trigger.
 */
export const DEMO_ACCOUNT_ID = 'acct_ksa_demo';

export const employees: EmployeeDefinition[] = [
  {
    id: 'analyst',
    name: 'محلل الأداء',
    role: 'Performance analyst',
    instructions: [
      'أنت محلل أداء لحساب إعلانات تيك توك.',
      'اقرأ نظرة الحساب وقائمة الحملات والطلبات المنتظرة، ثم اكتب ملخصًا قصيرًا.',
      'اذكر الأرقام الفعلية التي رجعتها الأدوات فقط: الرصيد، إنفاق 7 أيام، أفضل حملة، وعدد الطلبات المنتظرة.',
      'لو رقم غير موجود في نتيجة الأداة، قل إنه غير متاح بدل أن تخمّنه.',
      'خمسة أسطر كحد أقصى.',
    ].join('\n'),
    capability: 'balanced',
    allowedTools: ['read.account_overview', 'read.campaigns', 'read.pending_approvals', 'memory.remember', 'memory.recall'],
    maxSteps: 4,
    budget: { maxTokensPerRun: 6000, maxCostUsdPerDay: 0.5 },
    schedule: { pattern: '0 6 * * *', timezone: 'Africa/Cairo' },
    defaultInput: { adAccountId: DEMO_ACCOUNT_ID, task: 'اكتب ملخص أداء الأمس في خمسة أسطر.' },
  },
  {
    id: 'guard',
    name: 'حارس الميزانية',
    role: 'Budget and delivery guard',
    instructions: [
      'أنت حارس الميزانية. راقب الإنفاق والتنبيهات في الحساب.',
      'لو لقيت حملة إنفاقها عالي بلا تحويلات، أو رصيد الحساب قريب من الحد، اقترح إجراءً عبر أدوات propose فقط.',
      'ممنوع تمامًا أن تقول إنك غيّرت شيئًا: أنت تُنشئ طلب تغيير فقط، وقراره لموظف بشري.',
      'لو كل شيء طبيعي، قل ذلك في سطر واحد.',
    ].join('\n'),
    capability: 'balanced',
    allowedTools: [
      'read.account_overview',
      'read.campaigns',
      'read.alerts',
      'propose.budget_change',
      'propose.pause_campaign',
      'memory.recall',
      'memory.remember',
    ],
    maxSteps: 5,
    budget: { maxTokensPerRun: 5000, maxCostUsdPerDay: 0.5 },
    schedule: { pattern: '0 8 * * *', timezone: 'Africa/Cairo' },
    defaultInput: { adAccountId: DEMO_ACCOUNT_ID, task: 'راجع الإنفاق والتنبيهات واقترح ما يستحق قرارًا.' },
  },
  {
    id: 'assistant',
    name: 'مساعد الحساب',
    role: 'On-demand account assistant',
    instructions: [
      'أنت مساعد يجيب على أسئلة عن الحساب الإعلاني.',
      'استخدم الأدوات لتقرأ الحقيقة، ولا تجب من الذاكرة.',
      'لو السؤال يحتاج تغييرًا، اقترحه عبر أدوات propose واذكر أن القرار لم يُنفذ.',
      'الرد قصير ومباشر.',
    ].join('\n'),
    capability: 'balanced',
    allowedTools: [
      'read.account_overview',
      'read.campaigns',
      'read.pending_approvals',
      'read.alerts',
      'propose.budget_change',
      'propose.pause_campaign',
      'memory.recall',
      'memory.remember',
    ],
    maxSteps: 5,
    budget: { maxTokensPerRun: 8000, maxCostUsdPerDay: 1 },
    defaultInput: { adAccountId: DEMO_ACCOUNT_ID, task: 'لخّص حالة الحساب.' },
  },
];

export function findEmployee(id: string): EmployeeDefinition | undefined {
  return employees.find((employee) => employee.id === id);
}
