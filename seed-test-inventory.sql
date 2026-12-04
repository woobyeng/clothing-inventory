begin;
with products(product,sheet,slot) as (values
 ('[더미] 화이트 반팔 티셔츠','tops',0),
 ('[더미] 블랙 폴로 셔츠','tops',1),
 ('[더미] 하늘색 옥스퍼드 셔츠','tops',2),
 ('[더미] 그레이 맨투맨','tops',3),
 ('[더미] 딥그린 후드티','tops',4),
 ('[더미] 네이비 스트라이프 긴팔 티셔츠','tops',5),
 ('[더미] 베이지 케이블 니트','tops',6),
 ('[더미] 아이보리 카디건','tops',7),
 ('[더미] 워싱 데님 재킷','tops',8),
 ('[더미] 브릭 플리스 집업','tops',9),
 ('[더미] 인디고 스트레이트 데님','bottoms',0),
 ('[더미] 연청 와이드 데님','bottoms',1),
 ('[더미] 블랙 슬랙스','bottoms',2),
 ('[더미] 베이지 치노 팬츠','bottoms',3),
 ('[더미] 올리브 카고 팬츠','bottoms',4),
 ('[더미] 차콜 조거 팬츠','bottoms',5),
 ('[더미] 그레이 핀턱 팬츠','bottoms',6),
 ('[더미] 크림 리넨 팬츠','bottoms',7),
 ('[더미] 네이비 버뮤다 쇼츠','bottoms',8),
 ('[더미] 브라운 코듀로이 팬츠','bottoms',9)
), photos as (
 insert into public.product_photos (product,sample_sheet,sample_slot)
 select product,sheet,slot::smallint from products
 on conflict (product) do nothing returning product
)
insert into public.stock (product,size,quantity)
select product,size,5+floor(random()*6)::integer
from products cross join (values ('S'),('M'),('L'),('XL'),('XXL')) sizes(size)
on conflict (product,size) do nothing;
commit;
