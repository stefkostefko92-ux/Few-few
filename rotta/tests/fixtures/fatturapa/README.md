# Схемата на FatturaPA за тестовете

- `Schema_del_file_xml_FatturaPA_v1.2.2.xsd` — от
  https://www.fatturapa.gov.it/export/documenti/fatturapa/v1.2.2/Schema_del_file_xml_FatturaPA_v1.2.2.xsd
  (свалена 2026-12-02, SHA-256 на оригинала `cedaeece91d7a5334960143f0735ee020e6e94f33685b512f5899eb85c507e18`).
  Единствената промяна: `schemaLocation` на импорта на xmldsig сочи към локалния файл (тестовете са без мрежа).
- `xmldsig-core-schema.xsd` — от https://www.w3.org/TR/2002/REC-xmldsig-core-20020212/xmldsig-core-schema.xsd
  (SHA-256 `35cf8197da812c85e40d57891b35c94187569ed474a2dac813ce5090dafcd35c`).

Версиите 1.9/1.9.1 на спецификациите добавят кодове (TD29, RF20), не махат елементи — v1.2.2 стига за TD01/RF01.
Тестовете пускат `xmllint --schema` през `tests/xsd.ts`. Локално без xmllint проверката се пропуска, в CI е грешка.
