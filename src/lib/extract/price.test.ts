import assert from "node:assert/strict";
import test from "node:test";
import { formatTicketPrice } from "./price.ts";

const NUTCRACKER = `БИЛЕТЫ: https://clck.su/dLObU
15 декабря 18.00- на сцене Красноармейского ГДК
ЩЕЛКУНЧИК (Цена: 1300-1200-1000-900)
(балет в двух действиях, трех картинах)`;

test("щелкунчик: вилка из всех цен источника, без даты и времени", () => {
  assert.equal(formatTicketPrice(NUTCRACKER), "от 900 до 1300 ₽");
});

test("одна цена, вилка, «от» и бесплатно", () => {
  assert.equal(formatTicketPrice("Билеты 350 ₽, начало в 19:00"), "350 ₽");
  assert.equal(formatTicketPrice("Билеты 500 руб., возраст 6+"), "500 ₽");
  assert.equal(formatTicketPrice("Стоимость: 1 300 рублей"), "1300 ₽");
  assert.equal(formatTicketPrice("Билеты 500-700 руб."), "от 500 до 700 ₽");
  assert.equal(formatTicketPrice("от 500"), "от 500 ₽");
  assert.equal(formatTicketPrice("билеты от 500 рублей"), "от 500 ₽");
  assert.equal(formatTicketPrice("от 500 до 1000 руб."), "от 500 до 1000 ₽");
  assert.equal(formatTicketPrice("Вход свободный, 6+"), "Бесплатно");
  assert.equal(formatTicketPrice("Вход без билетов"), "Бесплатно");
  assert.equal(formatTicketPrice("Вход бесплатный"), "Бесплатно");
  assert.equal(formatTicketPrice("Бесплатно"), "Бесплатно");
  assert.equal(formatTicketPrice("Цена: 0 ₽"), "Бесплатно");
  assert.equal(formatTicketPrice("0 руб."), "Бесплатно");
  assert.equal(formatTicketPrice("Приглашаем на концерт в субботу"), null);
  assert.equal(formatTicketPrice(""), null);
  assert.equal(formatTicketPrice(null), null);
});

test("даты, часы, телефон, возраст, адрес и год не становятся ценой", () => {
  const noisy = `Приглашаем 15 декабря в 18:00, ул. Академика Янгеля, 33.
6+, 12+. Дом №11, 1950-х, 510 кв. м. Тел. (496) 538-21-27.
Завтра с 10 до 14. Год 2026.`;
  assert.equal(formatTicketPrice(noisy), null);
  assert.equal(formatTicketPrice("с 9:00 до 17:00 отключение"), null);
  assert.equal(formatTicketPrice("от 6 лет, 0+"), null);
  assert.equal(
    formatTicketPrice("вход свободный, адрес: улица Академика Янгеля, 33"),
    "Бесплатно",
  );
  assert.equal(
    formatTicketPrice(`${noisy}\nЦена: 1300-1200-1000-900`),
    "от 900 до 1300 ₽",
  );
});

test("пушкинская карта остаётся рядом с ценой, если она есть в тексте", () => {
  assert.equal(
    formatTicketPrice("Билеты 500 руб. Можно пушкинской картой. 6+"),
    "500 ₽, Пушкинская карта",
  );
  assert.equal(formatTicketPrice("Вход свободный. Пушкинская карта не нужна."), "Бесплатно, Пушкинская карта");
  assert.equal(formatTicketPrice("Концерт в Пушкинском городском округе, билеты 400 руб."), "400 ₽");
});

test("уже собранная строка не меняется при повторном разборе", () => {
  for (const ready of ["350 ₽", "от 500 ₽", "от 900 до 1300 ₽", "Бесплатно", "500 ₽, Пушкинская карта"]) {
    assert.equal(formatTicketPrice(ready), ready);
  }
  assert.equal(formatTicketPrice("1300-1200-1000-900"), "от 900 до 1300 ₽");
  assert.equal(formatTicketPrice("500 руб."), "500 ₽");
  assert.equal(formatTicketPrice("вход свободный"), "Бесплатно");
});
