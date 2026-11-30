import { merchantKeyOf } from './merchant-key.js';

describe('merchantKeyOf', () => {
  it.each([
    // [raw merchant text on the Statement, expected Merchant key]
    ['Zapatería Luis', 'ZAPATERIA LUIS'],
    ['  carrefour   express  ', 'CARREFOUR EXPRESS'],
    ['MERPAGO*MCDONALDS', 'MCDONALDS'],
    ['MERPAGO* LA ANONIMA', 'LA ANONIMA'],
    ['MP*FARMACITY', 'FARMACITY'],
    ['MERCADOPAGO*SUBE', 'SUBE'],
    ['PEDIDOSYA*BURGER KING', 'BURGER KING'],
    ['DLO*SPOTIFY', 'SPOTIFY'],
    ['PAYU*AR*UBER', 'UBER'],
    ['PAYPAL *STEAM', 'STEAM'],
    ['NETFLIX.COM 4419', 'NETFLIX.COM'],
    ['STARBUCKS #1234', 'STARBUCKS'],
    ['SHELL ESTACION 00123456', 'SHELL ESTACION'],
    ['ZAPATERIA LUIS C.02/03', 'ZAPATERIA LUIS'],
    ['ZAPATERIA LUIS CUOTA 02/03', 'ZAPATERIA LUIS'],
    ['ZAPATERIA LUIS 02/03', 'ZAPATERIA LUIS'],
    ['7 ELEVEN', '7 ELEVEN'],
    // Shapes seen on real Statements.
    ['MERPAGO DOMUMSMART', 'DOMUMSMART'],
    ['MERPAGO*MERCADOLIBRE C.01/12', 'MERCADOLIBRE'],
    ['DLOCAL*NETFLIX C', 'NETFLIX C'],
    ['SPORT 78 C.01/06', 'SPORT 78'],
    ['ATOCHA Cuota 03/04', 'ATOCHA'],
    ['MARINAS DEL YAGU 000000036261572', 'MARINAS DEL YAGU'],
    ['PERSONAL 100318448711001', 'PERSONAL'],
    ['Google One A35536503USD 1,99', 'GOOGLE ONE'],
    ['GRIMOLDI SN 01', 'GRIMOLDI'],
    ['WWW.PLATEANET.COM/SCHARGE', 'WWW.PLATEANET.COM/SCHARGE'],
  ])('%s → %s', (raw, expected) => {
    expect(merchantKeyOf(raw)).toBe(expected);
  });

  it.each([
    ['GOOGLE *YOUTUBEP P1OIMC1A', 'GOOGLE *YOUTUBEP X9ZZ12AB'],
    ['APPLE.COM/BILL MKX85MBL8GA0', 'APPLE.COM/BILL MTNK2SKZW USD 0,99'],
  ])('gives the same key to one Merchant across months: %s / %s', (thisMonth, nextMonth) => {
    expect(merchantKeyOf(thisMonth)).not.toBeNull();
    expect(merchantKeyOf(thisMonth)).toBe(merchantKeyOf(nextMonth));
  });

  it.each(['MERPAGO*', 'MERPAGO', 'MP *', 'PEDIDOSYA* 123456', '   ', '0001234'])(
    'yields no key for a bare gateway or reference: %j',
    (raw) => {
      expect(merchantKeyOf(raw)).toBeNull();
    },
  );
});
