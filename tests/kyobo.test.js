require('./site-contract')({
  name: '교보문고',
  url: 'https://search.kyobobook.co.kr/search?keyword=test',
  fixture: 'kyobo.html',
  knownBug: '.prod_info가 제목 요소라서 제목까지 검사한다',
});
