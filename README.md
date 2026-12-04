# USS2, GAFH

## 로컬에서 실행

PowerShell에서 이 폴더를 열고 `python .\serve.py`를 실행합니다. 사용 가능한 포트가 자동으로 선택되고 Windows 기본 브라우저가 열립니다. 브라우저가 자동으로 열리지 않으면 PowerShell에 표시된 주소를 같은 PC의 Chrome 또는 Edge에 붙여넣으세요. 실행 중에는 PowerShell 창을 열어 두세요.

로그인하려면 아래 Supabase 설정을 완료해야 합니다. 테스트할 때는 가상 상품과 배송지를 사용하세요. 직원 계정의 데이터베이스 역할은 customer입니다.

## 실제 계정 연결

1. Supabase 프로젝트를 만들고 SQL Editor에서 schema.sql을 한 번 실행합니다.
2. Authentication 설정에서 신규 가입을 끄고, Users에서 관리자와 고객 계정을 수동으로 생성합니다. 로그인 전에 이메일을 확정 처리합니다.
3. SQL Editor에서 각 계정 UUID를 등록합니다. 총관리자와 관리자 역할은 각각 한 계정만 등록할 수 있습니다. 두 역할 모두 재고와 배송을 관리합니다.

```sql
insert into public.staff(id, role) values
  ('총관리자 UUID', 'owner'),
  ('관리자 UUID', 'admin'),
  ('고객 UUID', 'customer');
```

4. config.js에 프로젝트 URL과 공개용 Publishable key를 입력합니다. 비밀 키나 실제 계정 정보는 웹 파일에 넣지 않습니다.
5. 정적 호스팅에는 index.html, styles.css, app.js, data.js, config.js를 배포합니다. GitHub Pages에서 테스트할 때는 이 파일들과 빈 .nojekyll 파일을 배포 소스 루트에 둡니다.

## 사용 흐름

관리자가 상품과 사이즈별 초기 수량을 등록합니다. 고객은 상품을 하나 이상 담고 수량과 배송지를 입력합니다. 요청이 성공하면 재고가 차감되고 배송 대기로 기록됩니다. 관리자는 배송 요청에서 대기 건들을 선택해 일괄 발송 처리하거나 발송 전에 취소해 재고를 복구할 수 있습니다.





## 상품 사진과 테스트 재고

새 Supabase 프로젝트에서는 schema.sql 다음에 product-photos.sql, register-stock.sql, realtime-stock.sql, disable-address-book.sql, inventory-settings.sql을 순서대로 실행합니다. 테스트 재고가 필요하면 seed-test-inventory.sql을 실행합니다. 이미 등록된 테스트 수량은 이 스크립트를 다시 실행해도 유지됩니다. 샘플 사진을 표시하려면 sample-tops.png와 sample-bottoms.png도 다른 웹 파일과 함께 배포합니다.

관리자는 재고 등록 탭에서 상품명, 사이즈, 수량, 사진을 입력할 수 있습니다. PC에서는 파일 탐색기를, 모바일에서는 갤러리 또는 카메라를 이용합니다. 기존 사진은 같은 탭의 상품 사진 등록·변경에서 교체할 수 있습니다. 상품에 등록한 사진은 모든 사이즈에 표시됩니다.

관리자와 총관리자는 설정에서 부족 재고 기준을 바꿀 수 있습니다. 기본값은 3개이며, 기준 이하인 모든 사이즈별 재고에 경고가 표시됩니다.
