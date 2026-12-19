import { describe, expect, it } from 'vitest';
import { previewOf, renderTemplateBody, templateBody, templateParamCount } from '../src/messages/templates';

const COMPONENTS = [
  { type: 'HEADER', format: 'TEXT', text: 'عرض العمرة' },
  { type: 'BODY', text: 'مرحباً {{1}}، عرضنا لك {{2}} ر.س. للاستفسار رد على هذه الرسالة.' },
  { type: 'FOOTER', text: 'رقيم' },
];

describe('what a template will say', () => {
  it('reads the body and ignores the header and footer', () => {
    expect(templateBody(COMPONENTS)).toContain('مرحباً {{1}}');
    expect(templateBody(COMPONENTS)).not.toContain('رقيم');
  });

  it('fills the parameters in the order they were given', () => {
    const body = templateBody(COMPONENTS);
    expect(renderTemplateBody(body, ['سارة', '4200'])).toBe(
      'مرحباً سارة، عرضنا لك 4200 ر.س. للاستفسار رد على هذه الرسالة.',
    );
  });

  it('leaves a missing parameter visible instead of dropping it', () => {
    const body = templateBody(COMPONENTS);
    expect(renderTemplateBody(body, ['سارة'])).toContain('{{2}}');
  });

  it('counts the parameters the template declares', () => {
    expect(templateParamCount(templateBody(COMPONENTS))).toBe(2);
    expect(templateParamCount(null)).toBe(0);
  });

  it('answers with no body rather than an invented one', () => {
    expect(templateBody([])).toBeNull();
    expect(templateBody('not-an-array')).toBeNull();
    expect(previewOf({ templateName: 'x', language: 'ar', params: [], body: null }).body).toBeNull();
  });

  it('previews exactly what the send will carry', () => {
    const preview = previewOf({
      templateName: 'umrah_offer',
      language: 'ar',
      params: ['سارة', '4200'],
      body: templateBody(COMPONENTS),
    });
    expect(preview).toEqual({
      template: 'umrah_offer',
      language: 'ar',
      params: ['سارة', '4200'],
      body: 'مرحباً سارة، عرضنا لك 4200 ر.س. للاستفسار رد على هذه الرسالة.',
    });
  });
});
