import { describeSelection } from '@/components/GradePicker';

describe('describeSelection (uses the grading code shared with the server)', () => {
  it('describes valid targets with their depth', () => {
    expect(describeSelection({ scaleId: 'uni-6-10', value: '10' })).toEqual({ ok: true, text: expect.stringMatching(/Odlično/) });
  });
  it('returns the validation message for invalid targets', () => {
    expect(describeSelection({ scaleId: 'percent', value: '150' })).toEqual({ ok: false, text: 'Unesi broj od 0 do 100.' });
    expect(describeSelection({ scaleId: 'custom', value: 'summa cum laude' }).ok).toBe(false);
  });
});
