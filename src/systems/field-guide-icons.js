// 宋元博物谱录 · 工笔淡彩矢量插画库（viewBox 0 0 160 144）
// 统一宣纸水晕底衬、矿物质颜料渐变与细劲墨线，涵盖全部 74 组基础图谱与 46 项词条专图（117 项图鉴一物一画）。

const GRADIENTS = {
  'g-fur': '<linearGradient id="g-fur" x1="15%" y1="8%" x2="85%" y2="95%"><stop offset="0%" stop-color="#f1dab0"/><stop offset="52%" stop-color="#d2a36a"/><stop offset="100%" stop-color="#9b6d3f"/></linearGradient>',
  'g-fur-l': '<linearGradient id="g-fur-l" x1="20%" y1="0%" x2="80%" y2="100%"><stop offset="0%" stop-color="#fffaf0"/><stop offset="60%" stop-color="#f2e4c7"/><stop offset="100%" stop-color="#d6be93"/></linearGradient>',
  'g-wood': '<linearGradient id="g-wood" x1="10%" y1="0%" x2="90%" y2="100%"><stop offset="0%" stop-color="#dec097"/><stop offset="52%" stop-color="#b48658"/><stop offset="100%" stop-color="#7c5533"/></linearGradient>',
  'g-bamboo': '<linearGradient id="g-bamboo" x1="0%" y1="0%" x2="100%" y2="100%"><stop offset="0%" stop-color="#dce8ba"/><stop offset="52%" stop-color="#9cb874"/><stop offset="100%" stop-color="#5d7c49"/></linearGradient>',
  'g-leaf': '<linearGradient id="g-leaf" x1="15%" y1="5%" x2="85%" y2="95%"><stop offset="0%" stop-color="#cee4ba"/><stop offset="52%" stop-color="#7ea971"/><stop offset="100%" stop-color="#48724e"/></linearGradient>',
  'g-pine': '<linearGradient id="g-pine" x1="15%" y1="0%" x2="85%" y2="100%"><stop offset="0%" stop-color="#a5c7ab"/><stop offset="52%" stop-color="#5b8b6f"/><stop offset="100%" stop-color="#355d4c"/></linearGradient>',
  'g-water': '<linearGradient id="g-water" x1="15%" y1="0%" x2="85%" y2="100%"><stop offset="0%" stop-color="#e3f4f0"/><stop offset="50%" stop-color="#96cdc5"/><stop offset="100%" stop-color="#529492"/></linearGradient>',
  'g-stone': '<linearGradient id="g-stone" x1="15%" y1="5%" x2="85%" y2="95%"><stop offset="0%" stop-color="#e7e4d7"/><stop offset="52%" stop-color="#b2b7a7"/><stop offset="100%" stop-color="#717a6c"/></linearGradient>',
  'g-clay': '<linearGradient id="g-clay" x1="18%" y1="5%" x2="85%" y2="95%"><stop offset="0%" stop-color="#e5c5a3"/><stop offset="52%" stop-color="#bf8a63"/><stop offset="100%" stop-color="#835539"/></linearGradient>',
  'g-petal': '<linearGradient id="g-petal" x1="25%" y1="0%" x2="75%" y2="100%"><stop offset="0%" stop-color="#fff5f7"/><stop offset="46%" stop-color="#f5b8c7"/><stop offset="100%" stop-color="#d4728c"/></linearGradient>',
  'g-gold': '<linearGradient id="g-gold" x1="20%" y1="0%" x2="80%" y2="100%"><stop offset="0%" stop-color="#fff4c4"/><stop offset="52%" stop-color="#e5bd67"/><stop offset="100%" stop-color="#b58332"/></linearGradient>',
  'g-ivory': '<linearGradient id="g-ivory" x1="20%" y1="0%" x2="80%" y2="100%"><stop offset="0%" stop-color="#fffefa"/><stop offset="58%" stop-color="#efeae0"/><stop offset="100%" stop-color="#cdc5b0"/></linearGradient>',
  'g-lacquer': '<linearGradient id="g-lacquer" x1="15%" y1="0%" x2="85%" y2="100%"><stop offset="0%" stop-color="#e8947d"/><stop offset="50%" stop-color="#bc5240"/><stop offset="100%" stop-color="#762b22"/></linearGradient>',
  'g-indigo': '<linearGradient id="g-indigo" x1="15%" y1="0%" x2="85%" y2="100%"><stop offset="0%" stop-color="#bdd4da"/><stop offset="52%" stop-color="#6e96a7"/><stop offset="100%" stop-color="#3c6074"/></linearGradient>',
  'g-thatch': '<linearGradient id="g-thatch" x1="20%" y1="0%" x2="80%" y2="100%"><stop offset="0%" stop-color="#f3e5bc"/><stop offset="55%" stop-color="#ccb27c"/><stop offset="100%" stop-color="#967c4b"/></linearGradient>',
  'g-roof': '<linearGradient id="g-roof" x1="20%" y1="0%" x2="80%" y2="100%"><stop offset="0%" stop-color="#becac6"/><stop offset="52%" stop-color="#7a8f8f"/><stop offset="100%" stop-color="#4c6063"/></linearGradient>',
  'g-slate': '<linearGradient id="g-slate" x1="15%" y1="0%" x2="85%" y2="100%"><stop offset="0%" stop-color="#8b9289"/><stop offset="55%" stop-color="#535b54"/><stop offset="100%" stop-color="#2f3630"/></linearGradient>',
  'g-fire': '<linearGradient id="g-fire" x1="50%" y1="0%" x2="50%" y2="100%"><stop offset="0%" stop-color="#fff6c7"/><stop offset="48%" stop-color="#f3a146"/><stop offset="100%" stop-color="#c64e26"/></linearGradient>'
};

const WASH_TINTS = {
  green: ['#b9d4ab', '#dce8d0'],
  water: ['#a8d6d1', '#dceee9'],
  ochre: ['#dec59c', '#efe2c8'],
  blossom: ['#ecc0cb', '#f7dfe5'],
  stone: ['#bfc7b9', '#e2e5db'],
  gold: ['#ebd39b', '#f6ead0'],
  indigo: ['#b3cad3', '#dce7eb']
};

const SHADOW = '<ellipse cx="80" cy="122" rx="46" ry="7" fill="#6b745d" fill-opacity=".14" stroke="none"/>';

// [washKey, innerSvg]
const BASE_ICONS = {
  // === 生灵 ===
  animal: ['ochre',
    SHADOW +
    '<path fill="#a3774c" d="M61 86C61 98 60 109 61 116C62 119 67 119 68 116L68 88Z"/>' +
    '<path fill="#a3774c" d="M90 85C90 96 90 108 91 116C91 119 96 119 97 116L97 86Z"/>' +
    '<path fill="url(#g-fur)" d="M40 72C26 62 21 44 31 37C36 33 42 36 41 42C39 47 34 48 36 56C38 62 43 66 49 67Z"/>' +
    '<path fill="url(#g-fur)" d="M42 74C41 58 55 51 75 53C87 54 96 54 103 48C105 42 110 38 117 40C123 41 128 46 135 49C139 51 139 56 135 59C131 62 124 63 119 64C115 69 111 76 108 82L107 117C107 120 100 120 99 117L97 90C86 92 71 91 61 88L54 117C53 120 46 120 46 116L47 92C43 87 42 81 42 74Z"/>' +
    '<path fill="url(#g-fur-l)" stroke="none" d="M62 87C72 90 86 90 97 88C103 82 108 74 111 65C104 70 96 76 86 78C76 80 68 79 62 87Z"/>' +
    '<path fill="url(#g-fur-l)" stroke="none" d="M118 53C124 52 132 51 136 53C135 57 128 61 119 62C116 59 116 55 118 53Z"/>' +
    '<path fill="#9d6f44" d="M107 44L103 29C103 27 106 27 108 29L115 39Z"/>' +
    '<path fill="url(#g-fur)" d="M113 43L115 27C116 25 120 26 121 29L124 43C120 45 116 45 113 43Z"/>' +
    '<path fill="#b8885c" stroke="none" d="M115 41L117 31L121 41Z"/>' +
    '<ellipse cx="136.5" cy="51.5" rx="2.6" ry="2.1" fill="#2f3831" stroke="none"/>' +
    '<circle cx="122" cy="49" r="2.2" fill="#2c332d" stroke="none"/>' +
    '<circle cx="122.7" cy="48.2" r=".75" fill="#fffdf7" stroke="none"/>' +
    '<path d="M126 57.5C129 59 133 58 135 56.5" stroke-width="1"/>' +
    '<path d="M47 72C53 76 58 81 59 87M102 64C106 67 108 72 108 77M35 41C31 44 30 51 35 58" stroke="#6d4c2c" stroke-width=".95" opacity=".55"/>' +
    '<path d="M32 122C34 116 37 113 38 118M37 122C40 117 42 115 43 119M116 122C118 117 121 114 122 119" stroke="#628057" stroke-width="1.1"/>'
  ],
  bird: ['green',
    '<path d="M18 112C48 103 92 94 142 84M68 99C76 92 84 85 90 79" stroke="#7c5738" stroke-width="2.2"/>' +
    '<path fill="url(#g-leaf)" d="M120 88C127 77 139 74 146 78C140 87 129 91 120 88ZM30 108C23 99 16 97 11 101C16 109 24 111 30 108Z"/>' +
    '<path fill="#6d513b" d="M52 79L24 91L28 97L59 88Z"/>' +
    '<path fill="url(#g-ivory)" d="M54 78C56 62 72 48 92 49C105 50 112 58 110 68C108 82 93 93 74 91C63 90 54 85 54 78Z"/>' +
    '<path fill="url(#g-fur)" d="M54 77C56 59 73 45 94 46C104 47 110 53 109 59C101 58 93 61 86 67C76 74 64 78 54 77Z"/>' +
    '<path fill="#9d7049" d="M60 76C69 65 84 62 96 67C91 77 77 83 60 76Z"/>' +
    '<path d="M68 74C76 70 84 69 91 71M74 78C80 76 86 75 91 75" stroke="#efe2c7" stroke-width=".95" opacity=".75"/>' +
    '<path fill="#45392f" d="M108 55L120 58L108 62Z"/>' +
    '<circle cx="101" cy="54" r="2.2" fill="#262c27" stroke="none"/>' +
    '<circle cx="101.7" cy="53.3" r=".7" fill="#fffdf7" stroke="none"/>' +
    '<ellipse cx="97" cy="60" rx="3.2" ry="2" fill="#634836" fill-opacity=".6" stroke="none"/>' +
    '<path d="M78 90L76 102M86 89L88 100M72 102L82 101M84 100L93 99" stroke="#5b4432" stroke-width="1.35"/>'
  ],
  fish: ['water',
    '<path d="M22 110C48 104 82 114 114 107C126 104 136 106 142 108M34 122C64 117 98 125 130 119" stroke="#6aa5a0" stroke-width="1.1" opacity=".55"/>' +
    '<path fill="url(#g-petal)" d="M107 69C120 55 133 44 142 48C136 59 133 66 131 72C134 79 138 88 142 97C131 99 118 89 107 76Z"/>' +
    '<path fill="url(#g-gold)" d="M63 51C73 36 88 33 98 44C91 49 85 52 78 54Z"/>' +
    '<path fill="url(#g-gold)" d="M68 92C75 103 86 106 94 101C89 96 84 93 78 90Z"/>' +
    '<path fill="url(#g-gold)" d="M24 73C35 51 66 43 96 57C106 62 113 67 116 72C112 78 104 84 93 89C65 101 35 94 24 73Z"/>' +
    '<path fill="url(#g-petal)" stroke="none" opacity=".72" d="M36 62C54 48 80 48 100 61C88 64 76 62 64 65C52 67 42 66 36 62Z"/>' +
    '<path fill="url(#g-ivory)" stroke="none" opacity=".68" d="M35 81C54 94 80 93 102 82C86 84 68 85 52 81Z"/>' +
    '<path d="M49 58C45 68 45 78 51 87" stroke-width="1.35"/>' +
    '<path d="M62 63C66 67 66 74 62 78M73 61C77 65 77 72 73 76M73 74C77 78 77 83 73 86M85 63C89 67 89 73 85 77M85 75C89 78 89 83 85 85M96 67C99 70 99 75 96 78" stroke="#99642c" stroke-width="1" opacity=".62"/>' +
    '<path fill="url(#g-gold)" d="M52 80C46 92 52 101 63 97C61 91 58 86 56 80Z"/>' +
    '<path d="M25 75C19 80 16 86 18 91M28 77C24 83 23 88 26 92" stroke="#9b6a35" stroke-width="1.15"/>' +
    '<circle cx="38" cy="68" r="3.1" fill="#fffdf7" stroke-width="1.1"/>' +
    '<circle cx="37.6" cy="68" r="1.7" fill="#252c28" stroke="none"/>' +
    '<circle cx="37" cy="67.2" r=".6" fill="#fff" stroke="none"/>'
  ],
  dragonfly: ['water',
    '<path d="M34 128C40 106 49 92 60 80" stroke="#5a8052" stroke-width="1.8"/>' +
    '<path fill="url(#g-leaf)" d="M46 105C32 101 24 91 27 86C36 87 44 95 48 103Z"/>' +
    '<path fill="url(#g-water)" fill-opacity=".68" d="M77 62C58 43 32 32 21 39C14 44 21 56 42 62C56 66 68 67 77 66Z"/>' +
    '<path fill="url(#g-water)" fill-opacity=".68" d="M83 62C102 43 128 32 139 39C146 44 139 56 118 62C104 66 92 67 83 66Z"/>' +
    '<path fill="url(#g-water)" fill-opacity=".55" d="M77 69C57 64 33 65 26 74C22 80 31 89 49 85C62 82 71 77 77 73Z"/>' +
    '<path fill="url(#g-water)" fill-opacity=".55" d="M83 69C103 64 127 65 134 74C138 80 129 89 111 85C98 82 89 77 83 73Z"/>' +
    '<path d="M74 63C54 48 34 42 24 44M86 63C106 48 126 42 136 44M74 71C55 71 38 74 30 78M86 71C105 71 122 74 130 78" stroke="#4d8580" stroke-width=".85" opacity=".6"/>' +
    '<path fill="url(#g-pine)" d="M75 51C75 46 85 46 85 51L84 68C84 72 76 72 76 68Z"/>' +
    '<path fill="url(#g-water)" d="M77.5 70H82.5L81.2 120C81 123 79 123 78.8 120Z"/>' +
    '<path d="M78 81H82M78.2 91H81.8M78.5 101H81.5M78.8 111H81.2" stroke="#2c5553" stroke-width="1"/>' +
    '<circle cx="76.5" cy="43" r="4.8" fill="url(#g-pine)"/>' +
    '<circle cx="83.5" cy="43" r="4.8" fill="url(#g-pine)"/>' +
    '<circle cx="75.3" cy="41.8" r="1.2" fill="#eef9f4" stroke="none" opacity=".8"/>' +
    '<circle cx="84.7" cy="41.8" r="1.2" fill="#eef9f4" stroke="none" opacity=".8"/>' +
    '<path d="M75 55L68 59L66 64M85 55L92 59L94 64" stroke-width="1.1"/>'
  ],
  shrimp: ['water',
    '<path d="M22 118C54 112 96 121 136 114" stroke="#6aa5a0" stroke-width="1.1" opacity=".5"/>' +
    '<path fill="url(#g-clay)" fill-opacity=".86" d="M40 76C34 55 46 37 68 35C95 32 116 48 118 71C120 90 105 106 84 108L66 102L79 90C94 87 100 76 96 65C92 55 78 51 66 56C56 60 51 69 52 79Z"/>' +
    '<path fill="url(#g-ivory)" stroke="none" opacity=".45" d="M52 44C69 37 92 40 106 54C96 47 76 44 58 49Z"/>' +
    '<path d="M62 37L61 57M78 36L74 55M94 41L86 58M108 52L94 67M115 69L97 77M110 88L93 85" stroke="#784c32" stroke-width="1.1" opacity=".7"/>' +
    '<path fill="url(#g-clay)" d="M66 102L50 106L55 114L69 107ZM67 104L58 118L66 121L74 107Z"/>' +
    '<path d="M46 66C32 42 18 32 12 36M50 61C44 33 34 18 22 18M44 74L22 92M48 77L32 103M56 79L47 104M66 77L62 96" stroke="#805337" stroke-width="1.15"/>' +
    '<circle cx="46" cy="59" r="2.6" fill="#2a312c" stroke="none"/>' +
    '<circle cx="46.8" cy="58.2" r=".8" fill="#fff" stroke="none"/>'
  ],
  mussel: ['water',
    SHADOW +
    '<path fill="url(#g-stone)" d="M24 94C21 63 45 38 78 35C108 32 135 55 137 83C139 102 121 116 92 118C61 120 27 112 24 94Z"/>' +
    '<path fill="url(#g-ivory)" stroke="none" opacity=".55" d="M36 96C40 70 62 50 92 46C112 44 126 56 130 74C116 64 95 62 72 70C53 76 42 86 36 96Z"/>' +
    '<path fill="url(#g-water)" stroke="none" opacity=".32" d="M29 97C56 113 94 114 124 99C112 111 88 117 61 115C44 113 33 106 29 97Z"/>' +
    '<path d="M33 93C38 62 63 44 96 42M46 101C55 71 78 55 110 53M63 107C73 82 94 69 122 67M82 111C93 94 109 84 129 83M101 112C111 103 121 98 131 96" stroke="#5c6556" stroke-width="1.1" opacity=".68"/>' +
    '<path d="M25 94C42 104 75 108 108 103" stroke="#424c40" stroke-width="1.4"/>' +
    '<path d="M18 124C54 118 102 126 142 120" stroke="#6aa5a0" stroke-width="1.1" opacity=".5"/>'
  ],
  stag: ['green',
    SHADOW +
    '<path fill="#d4cec0" d="M58 92L54 119C54 121 59 121 60 119L64 94Z"/>' +
    '<path fill="#d4cec0" d="M90 90L93 119C93 121 98 121 98 118L96 90Z"/>' +
    '<path fill="url(#g-ivory)" d="M38 86C37 73 48 67 66 68C79 69 89 67 95 62L101 44C103 39 109 37 115 39L124 42C127 43 127 47 123 49L114 51C111 59 108 72 106 84L103 119C103 121 97 121 97 118L95 92C84 94 69 94 58 91L50 119C49 121 44 121 44 118L47 93C41 91 38 89 38 86Z"/>' +
    '<path fill="#e3ddce" stroke="none" d="M46 84C56 89 75 91 95 88C98 83 101 77 102 71C92 78 74 82 54 80Z"/>' +
    '<path fill="url(#g-ivory)" d="M38 78C33 74 30 69 34 67C38 66 42 71 43 76Z"/>' +
    '<path fill="url(#g-ivory)" d="M100 43C95 38 92 33 96 32C100 32 104 37 104 42Z"/>' +
    '<path d="M103 39C98 29 94 21 91 15M98 29C91 27 86 24 83 20M96 23C100 18 103 15 106 13M108 38C113 27 118 19 123 14M114 27C120 26 125 23 129 19M116 22C113 17 112 13 112 10" stroke="#7d6e58" stroke-width="1.5"/>' +
    '<circle cx="112" cy="43.5" r="1.9" fill="#2c332d" stroke="none"/>' +
    '<circle cx="112.6" cy="42.9" r=".6" fill="#fff" stroke="none"/>' +
    '<ellipse cx="125" cy="44" rx="1.8" ry="1.4" fill="#3a3d38" stroke="none"/>' +
    '<path d="M44 118H50M97 118H103" stroke="#5d584d" stroke-width="2"/>'
  ],
  goat: ['green',
    SHADOW +
    '<path fill="#cfc8b8" d="M58 92L55 117C55 119 60 119 61 117L65 93Z"/>' +
    '<path fill="#cfc8b8" d="M90 91L92 117C92 119 97 119 97 117L96 90Z"/>' +
    '<path fill="url(#g-ivory)" d="M38 82C37 68 50 61 68 62C80 63 90 61 97 56L104 46C108 42 116 42 122 47L127 52C129 54 128 58 124 60L116 61C114 68 110 78 106 86L104 117C104 119 98 119 98 117L96 92C85 95 69 94 58 91L52 117C51 119 46 119 46 116L48 91C42 89 38 86 38 82Z"/>' +
    '<path fill="url(#g-ivory)" d="M39 74C33 68 32 62 36 62C40 62 43 68 43 74Z"/>' +
    '<path fill="#e3dccb" d="M116 61C118 67 119 73 115 76C112 72 111 66 112 61Z"/>' +
    '<path d="M106 45C100 34 90 29 82 34C87 35 95 38 101 46M111 44C107 32 97 26 89 30" stroke="#7c6e58" stroke-width="2"/>' +
    '<path fill="#ddd6c4" d="M105 49C99 50 96 54 99 56C103 56 106 53 107 50Z"/>' +
    '<circle cx="115" cy="51" r="1.9" fill="#2d322d" stroke="none"/>' +
    '<circle cx="115.6" cy="50.4" r=".6" fill="#fff" stroke="none"/>' +
    '<path d="M52 72C60 76 70 76 78 73M72 80C80 83 90 82 97 78" stroke="#afa794" stroke-width="1" opacity=".65"/>'
  ],
  buffalo: ['water',
    '<path fill="url(#g-water)" fill-opacity=".46" stroke="none" d="M16 96C44 90 76 100 112 93C128 90 140 93 146 96C146 112 128 122 80 122C34 122 16 112 16 96Z"/>' +
    '<path fill="url(#g-slate)" d="M26 96C30 74 48 62 72 63C88 64 100 63 108 58C115 53 124 54 130 61L139 70C142 74 140 80 134 83L122 86C117 91 113 94 110 96Z"/>' +
    '<path d="M111 57C104 42 93 36 84 41C90 44 99 49 105 58M123 56C131 44 141 41 148 46C142 48 134 51 127 60" stroke="#2d332e" stroke-width="2.5"/>' +
    '<circle cx="124" cy="67" r="2.1" fill="#1b201c" stroke="none"/><circle cx="124.7" cy="66.3" r=".7" fill="#fff" stroke="none"/>' +
    '<ellipse cx="136.5" cy="76" rx="2.3" ry="1.6" fill="#232824" stroke="none"/>' +
    '<path d="M68 62L66 52M74 62L75 52" stroke="#5a5649" stroke-width="1.25"/>' +
    '<path fill="url(#g-ivory)" d="M51 51C57 42 69 40 78 46C80 50 75 54 67 54C59 54 51 54 51 51Z"/>' +
    '<path fill="url(#g-ivory)" d="M74 45C77 37 78 29 82 27C85 26 88 29 86 32C83 36 82 42 80 48Z"/>' +
    '<path fill="url(#g-gold)" d="M86 28L96 31L86 33Z"/>' +
    '<circle cx="83.5" cy="29.5" r="1.2" fill="#222723" stroke="none"/>' +
    '<path d="M14 96C42 90 76 100 112 93C128 90 140 93 148 95M26 107C56 102 88 111 122 105M40 116C68 112 98 119 126 114" stroke="#5a9590" stroke-width="1.2" opacity=".75"/>'
  ],
  egret: ['water',
    '<path d="M18 118C48 112 86 122 122 116C134 114 142 116 146 117M34 126C66 122 98 128 128 124" stroke="#6aa5a0" stroke-width="1.1" opacity=".58"/>' +
    '<path d="M72 90L69 118M82 90L85 117M63 118H76M79 117H92" stroke="#4f564c" stroke-width="1.45"/>' +
    '<path fill="url(#g-ivory)" d="M40 86C52 67 78 62 96 72C102 76 101 85 90 90C74 96 52 94 34 89Z"/>' +
    '<path fill="url(#g-ivory)" d="M87 72C94 60 95 45 92 34C91 28 96 25 102 27C105 28 105 33 102 36C98 46 98 60 96 74Z"/>' +
    '<path fill="url(#g-gold)" d="M103 28L125 32L103 35Z"/>' +
    '<path d="M93 28C85 23 76 23 70 27M92 31C84 28 77 29 73 32M54 78C65 82 78 82 89 79" stroke="#6b7468" stroke-width="1" opacity=".7"/>' +
    '<circle cx="99" cy="30.5" r="1.6" fill="#232925" stroke="none"/>'
  ],
  crane: ['green',
    '<path d="M16 110C48 102 90 104 142 112" stroke="#6b5239" stroke-width="2.1"/>' +
    '<path fill="url(#g-pine)" d="M18 104C28 94 42 94 52 103C41 106 28 107 18 104ZM112 106C122 97 136 98 144 107C134 110 122 109 112 106Z"/>' +
    '<path d="M68 92L64 122M84 91L88 122" stroke="#414842" stroke-width="1.5"/>' +
    '<path fill="url(#g-ivory)" d="M38 86C54 63 83 61 102 74C108 79 104 89 91 93C72 99 48 95 28 89Z"/>' +
    '<path fill="url(#g-slate)" d="M26 89C36 80 51 80 62 87C50 93 36 96 22 95Z"/>' +
    '<path fill="url(#g-ivory)" d="M92 73C101 57 101 38 96 26C95 21 100 19 105 21C108 23 108 28 105 31C102 44 103 59 101 76Z"/>' +
    '<path fill="url(#g-slate)" stroke="none" d="M95 28C97 38 98 48 95 57C98 51 100 41 99 30Z"/>' +
    '<circle cx="99.5" cy="20.5" r="3.2" fill="url(#g-lacquer)" stroke="none"/>' +
    '<path fill="url(#g-gold)" d="M107 23L128 26L107 29Z"/>' +
    '<circle cx="103" cy="24.5" r="1.5" fill="#1f2421" stroke="none"/>'
  ],

  // === 草木 ===
  flower: ['blossom',
    '<path d="M22 120C48 104 72 84 96 62C110 49 122 39 134 31M62 93C52 80 44 68 38 56" stroke="#78533d" stroke-width="2.6"/>' +
    '<path fill="url(#g-leaf)" d="M40 58C26 52 17 41 20 35C31 35 41 44 43 56ZM92 67C106 67 118 75 119 82C107 84 96 77 92 67Z"/>' +
    '<path d="M23 38L40 54M95 70L115 79" stroke="#d8edc4" stroke-width=".9" opacity=".8"/>' +
    '<g transform="translate(86 52) rotate(-10)">' +
    '<path fill="url(#g-petal)" d="M0 -4C-10 -8 -14 -20 -9 -26C-5 -30 0 -27 0 -24C0 -27 5 -30 9 -26C14 -20 10 -8 0 -4Z"/>' +
    '<path fill="url(#g-petal)" transform="rotate(72)" d="M0 -4C-10 -8 -14 -20 -9 -26C-5 -30 0 -27 0 -24C0 -27 5 -30 9 -26C14 -20 10 -8 0 -4Z"/>' +
    '<path fill="url(#g-petal)" transform="rotate(144)" d="M0 -4C-10 -8 -14 -20 -9 -26C-5 -30 0 -27 0 -24C0 -27 5 -30 9 -26C14 -20 10 -8 0 -4Z"/>' +
    '<path fill="url(#g-petal)" transform="rotate(216)" d="M0 -4C-10 -8 -14 -20 -9 -26C-5 -30 0 -27 0 -24C0 -27 5 -30 9 -26C14 -20 10 -8 0 -4Z"/>' +
    '<path fill="url(#g-petal)" transform="rotate(288)" d="M0 -4C-10 -8 -14 -20 -9 -26C-5 -30 0 -27 0 -24C0 -27 5 -30 9 -26C14 -20 10 -8 0 -4Z"/>' +
    '<circle cx="0" cy="0" r="6" fill="#d36884" stroke="none"/>' +
    '<path d="M0 0L5 -8M0 0L9 3M0 0L0 10M0 0L-9 3M0 0L-5 -8" stroke="#fff2bc" stroke-width="1"/>' +
    '<circle cx="5" cy="-8" r="1.8" fill="url(#g-gold)" stroke="none"/><circle cx="9" cy="3" r="1.8" fill="url(#g-gold)" stroke="none"/><circle cx="0" cy="10" r="1.8" fill="url(#g-gold)" stroke="none"/><circle cx="-9" cy="3" r="1.8" fill="url(#g-gold)" stroke="none"/><circle cx="-5" cy="-8" r="1.8" fill="url(#g-gold)" stroke="none"/>' +
    '<circle cx="0" cy="0" r="2.8" fill="#ffe682" stroke="none"/>' +
    '</g>' +
    '<g transform="translate(46 74) scale(.56) rotate(18)">' +
    '<path fill="url(#g-petal)" d="M0 -4C-10 -8 -14 -20 -9 -26C-5 -30 0 -27 0 -24C0 -27 5 -30 9 -26C14 -20 10 -8 0 -4Z"/>' +
    '<path fill="url(#g-petal)" transform="rotate(72)" d="M0 -4C-10 -8 -14 -20 -9 -26C-5 -30 0 -27 0 -24C0 -27 5 -30 9 -26C14 -20 10 -8 0 -4Z"/>' +
    '<path fill="url(#g-petal)" transform="rotate(144)" d="M0 -4C-10 -8 -14 -20 -9 -26C-5 -30 0 -27 0 -24C0 -27 5 -30 9 -26C14 -20 10 -8 0 -4Z"/>' +
    '<path fill="url(#g-petal)" transform="rotate(216)" d="M0 -4C-10 -8 -14 -20 -9 -26C-5 -30 0 -27 0 -24C0 -27 5 -30 9 -26C14 -20 10 -8 0 -4Z"/>' +
    '<path fill="url(#g-petal)" transform="rotate(288)" d="M0 -4C-10 -8 -14 -20 -9 -26C-5 -30 0 -27 0 -24C0 -27 5 -30 9 -26C14 -20 10 -8 0 -4Z"/>' +
    '<circle cx="0" cy="0" r="5" fill="#e8b85c" stroke="none"/>' +
    '</g>' +
    '<path fill="url(#g-petal)" d="M128 31C133 21 142 20 144 27C144 33 136 37 128 31Z"/>' +
    '<path fill="url(#g-petal)" d="M108 103C113 98 119 101 116 107C113 110 108 108 108 103Z"/>'
  ],
  lotus: ['blossom',
    '<path d="M18 114C54 106 102 118 144 111M34 124C66 119 98 127 128 122" stroke="#6aa5a0" stroke-width="1.15" opacity=".55"/>' +
    '<path fill="url(#g-leaf)" d="M22 104C22 86 50 78 76 84L80 96L87 83C116 79 140 89 138 106C134 122 98 128 68 125C40 123 22 115 22 104Z"/>' +
    '<path d="M80 98L42 96M80 98L54 114M80 98L84 119M80 98L114 112M80 98L122 95" stroke="#d9ecc4" stroke-width=".95" opacity=".7"/>' +
    '<path d="M80 96V58M54 96C52 80 48 70 44 62" stroke="#4c744c" stroke-width="1.9"/>' +
    '<path fill="url(#g-petal)" d="M44 64C36 55 37 42 44 37C51 42 52 55 44 64Z"/>' +
    '<path fill="url(#g-petal)" d="M80 68C60 72 44 60 44 48C55 45 69 51 80 62Z"/>' +
    '<path fill="url(#g-petal)" d="M80 68C100 72 116 60 116 48C105 45 91 51 80 62Z"/>' +
    '<path fill="url(#g-petal)" d="M80 68C63 59 56 41 64 31C73 34 79 47 80 62Z"/>' +
    '<path fill="url(#g-petal)" d="M80 68C97 59 104 41 96 31C87 34 81 47 80 62Z"/>' +
    '<path fill="url(#g-petal)" d="M80 68C69 52 70 30 80 20C90 30 91 52 80 68Z"/>' +
    '<ellipse cx="80" cy="61" rx="8" ry="4.5" fill="url(#g-gold)"/>'
  ],
  leaf: ['green',
    SHADOW +
    '<path d="M72 122C72 90 77 56 88 26" stroke="#536f48" stroke-width="2"/>' +
    '<path fill="url(#g-leaf)" d="M74 91C42 94 24 76 28 58C44 50 66 64 76 84Z"/>' +
    '<path fill="url(#g-leaf)" d="M80 66C108 69 129 51 128 33C111 26 90 40 81 60Z"/>' +
    '<path fill="url(#g-leaf)" d="M84 36C74 22 79 14 88 18C94 22 92 31 86 38Z"/>' +
    '<path d="M34 62C49 71 61 78 73 86M122 37C107 47 94 55 82 62M48 63L55 75M106 43L99 54" stroke="#dcf0c6" stroke-width="1" opacity=".8"/>'
  ],
  bamboo: ['green',
    SHADOW +
    '<path fill="url(#g-bamboo)" d="M55 120L61 20H69L63 120Z"/>' +
    '<path fill="url(#g-bamboo)" d="M84 120L88 32H95L91 120Z"/>' +
    '<path d="M54 94H65M56 66H67M58 40H69M83 92H93M85 64H95M87 40H96" stroke="#395233" stroke-width="1.6"/>' +
    '<path fill="url(#g-leaf)" d="M62 49C45 36 28 36 18 45C31 48 47 50 62 49ZM61 52C44 52 31 61 25 72C38 69 51 61 61 52ZM92 58C109 44 127 44 139 53C125 57 108 59 92 58ZM91 61C109 62 123 71 130 83C115 79 101 71 91 61ZM89 39C102 25 117 22 127 27C115 33 102 37 89 39Z"/>'
  ],
  fern: ['green',
    SHADOW +
    '<path d="M54 122C66 86 82 52 104 22" stroke="#456b44" stroke-width="1.9"/>' +
    '<path fill="url(#g-leaf)" d="M62 101C45 102 31 97 26 91C39 87 54 90 64 96ZM68 85C50 84 37 78 33 72C47 69 61 73 71 80ZM75 68C59 66 47 60 44 54C57 52 69 57 78 63ZM84 52C71 49 61 44 59 38C70 37 79 42 86 48ZM68 94C84 99 98 99 107 93C96 86 81 85 70 89ZM75 77C92 82 106 81 114 75C103 68 88 68 78 72ZM83 60C98 63 111 62 118 56C108 50 94 50 85 55ZM92 43C104 44 114 42 119 36C110 32 99 34 93 39Z"/>' +
    '<path d="M104 22C109 17 115 20 112 25C110 28 106 27 106 24" stroke="#456b44" stroke-width="1.5"/>'
  ],
  branch: ['ochre',
    SHADOW +
    '<path fill="url(#g-wood)" d="M18 106C46 88 78 66 118 35L125 42C90 72 58 95 26 114C21 112 18 110 18 106Z"/>' +
    '<path fill="url(#g-wood)" d="M58 84L44 46L50 44L65 78Z"/>' +
    '<path fill="url(#g-wood)" d="M84 64L126 58L128 64L86 71Z"/>' +
    '<path d="M44 46L34 36M47 45L53 31M119 38L136 28M124 41L139 43M126 60L141 53M126 62L138 71M46 95L26 91M64 78C72 68 77 56 80 44" stroke="#6c4b30" stroke-width="2"/>' +
    '<ellipse cx="72" cy="76" rx="4.2" ry="2.4" transform="rotate(-34 72 76)" fill="#5c3f27" stroke="none"/>' +
    '<path d="M36 98L58 84M74 71L102 51M28 110C48 114 78 114 110 110" stroke="#7d6447" stroke-width="1" opacity=".6"/>'
  ],
  grass: ['green',
    SHADOW +
    '<path fill="url(#g-leaf)" d="M74 120C62 88 46 58 30 38C46 50 64 78 79 118ZM78 120C76 80 73 45 72 20C82 44 85 78 83 120ZM81 120C93 84 109 54 126 36C115 58 100 88 86 120ZM70 120C52 98 34 82 18 76C36 74 56 90 75 120ZM85 120C102 98 119 84 138 78C121 88 104 102 90 120Z"/>'
  ],
  grain: ['gold',
    SHADOW +
    '<path d="M72 122C74 88 79 56 89 24M74 102C56 88 40 84 26 88M75 104C94 94 111 90 126 84" stroke="#7c6e3b" stroke-width="1.8"/>' +
    '<g fill="url(#g-gold)">' +
    '<ellipse cx="75" cy="68" rx="6" ry="11" transform="rotate(-24 75 68)"/>' +
    '<ellipse cx="89" cy="70" rx="6" ry="11" transform="rotate(28 89 70)"/>' +
    '<ellipse cx="78" cy="50" rx="5.5" ry="10" transform="rotate(-20 78 50)"/>' +
    '<ellipse cx="92" cy="52" rx="5.5" ry="10" transform="rotate(24 92 52)"/>' +
    '<ellipse cx="82" cy="34" rx="5" ry="9" transform="rotate(-14 82 34)"/>' +
    '<ellipse cx="93" cy="36" rx="5" ry="9" transform="rotate(18 93 36)"/>' +
    '<ellipse cx="89" cy="23" rx="4.5" ry="8" transform="rotate(6 89 23)"/>' +
    '</g>' +
    '<path d="M72 56L62 42M84 40L76 24M94 42L106 28M92 60L106 48" stroke="#9b7b35" stroke-width=".9" opacity=".7"/>'
  ],
  millet: ['gold',
    SHADOW +
    '<path d="M50 122C50 86 55 54 64 32M88 122C90 86 96 56 106 34M48 96C34 86 24 78 18 74M52 104C64 96 74 90 80 86M88 98C76 89 68 83 64 78M92 106C106 98 118 92 132 88" stroke="#6f7e47" stroke-width="1.8"/>' +
    '<path fill="url(#g-gold)" d="M64 32C72 22 83 28 80 46C77 62 68 74 60 72C57 60 59 44 64 32Z"/>' +
    '<path fill="url(#g-gold)" d="M106 34C115 24 126 30 123 48C120 64 110 76 102 74C99 62 101 46 106 34Z"/>' +
    '<path d="M64 42L76 46M62 52L74 56M61 62L71 65M106 44L118 48M104 54L116 58M103 64L113 67" stroke="#996d28" stroke-width="1" opacity=".65"/>' +
    '<path d="M22 122H138" stroke="#7c7358" stroke-width="1.3"/>'
  ],
  tree: ['green',
    SHADOW +
    '<path fill="url(#g-wood)" d="M65 120C69 102 71 84 71 64H89C89 84 91 102 97 120C89 116 84 114 80 118C76 114 71 116 65 120Z"/>' +
    '<path d="M72 82L52 65M88 80L109 64M73 102L58 118M88 103L105 119" stroke="#6e4e34" stroke-width="2.1"/>' +
    '<path fill="url(#g-leaf)" d="M36 68C20 64 16 44 30 34C37 22 54 18 66 24C74 12 94 12 102 25C118 20 136 32 134 49C144 62 130 78 112 74C100 81 84 80 74 75C60 80 44 76 36 68Z"/>' +
    '<path fill="#d8ecc3" stroke="none" opacity=".42" d="M40 36C49 26 64 24 74 28C82 19 96 20 104 29C94 27 84 31 74 36C62 34 50 38 40 36Z"/>' +
    '<path d="M48 56C56 62 66 62 74 58M86 58C96 63 108 62 117 56" stroke="#486e49" stroke-width="1.1" opacity=".55"/>'
  ],
  pine: ['green',
    SHADOW +
    '<path fill="url(#g-wood)" d="M52 122C56 102 62 84 54 62C50 51 60 39 74 32L79 37C67 44 61 52 64 62C69 78 67 100 64 122Z"/>' +
    '<path d="M62 72C82 68 102 66 122 68M58 54C46 53 36 54 28 56" stroke="#6b4b32" stroke-width="2.4"/>' +
    '<path fill="url(#g-pine)" d="M46 37C58 22 82 18 104 26C112 29 114 36 106 39C88 42 64 42 46 37Z"/>' +
    '<path fill="url(#g-pine)" d="M18 59C29 45 50 42 70 49C77 52 77 59 69 61C52 63 32 63 18 59Z"/>' +
    '<path fill="url(#g-pine)" d="M78 70C92 56 116 54 136 62C143 65 142 72 133 74C114 76 94 75 78 70Z"/>' +
    '<path d="M56 32C69 27 85 27 98 31M28 54C40 49 54 49 64 53M88 66C102 61 118 61 130 65" stroke="#cde2cb" stroke-width="1" opacity=".65"/>'
  ],
  shoot: ['green',
    SHADOW +
    '<path fill="url(#g-bamboo)" d="M50 119C46 86 58 50 78 18C99 48 112 85 108 119C90 124 68 124 50 119Z"/>' +
    '<path fill="url(#g-thatch)" opacity=".72" d="M52 94C64 85 78 82 88 94C74 102 60 105 50 106Z"/>' +
    '<path fill="url(#g-thatch)" opacity=".72" d="M106 94C94 84 80 82 70 94C84 102 98 105 108 106Z"/>' +
    '<path fill="url(#g-wood)" opacity=".52" d="M56 72C68 62 82 62 96 74C82 81 68 82 54 78Z"/>' +
    '<path d="M64 46C74 54 84 54 94 46M57 68C72 78 88 78 102 67M52 92C70 104 90 104 108 92M24 122C58 115 102 115 136 122" stroke="#534931" stroke-width="1.35"/>'
  ],
  radish: ['green',
    SHADOW +
    '<path fill="url(#g-water)" fill-opacity=".45" stroke="none" d="M18 96H142V116H18Z"/>' +
    '<path fill="url(#g-leaf)" d="M62 57C50 44 45 31 53 27C60 28 65 40 66 55ZM66 56C65 40 70 28 77 29C80 35 76 47 70 57ZM94 53C85 38 83 25 91 23C97 26 99 39 98 52ZM98 53C104 39 114 29 120 33C121 40 112 49 102 55Z"/>' +
    '<path fill="url(#g-ivory)" d="M54 88C51 70 57 56 66 55C75 56 80 70 76 88Z"/>' +
    '<path fill="url(#g-ivory)" d="M84 88C82 68 89 52 98 52C107 52 112 68 108 88Z"/>' +
    '<path fill="url(#g-bamboo)" d="M26 86H134C128 110 108 120 80 120C52 120 32 110 26 86Z"/>' +
    '<path d="M36 96C62 104 98 104 124 96M46 108C68 114 92 114 114 108M52 86L56 116M80 86V120M108 86L104 116" stroke="#6d5d3d" stroke-width="1.15" opacity=".7"/>' +
    '<path d="M16 118C52 112 106 122 144 115" stroke="#5e9994" stroke-width="1.2"/>'
  ],
  'tea-herbs': ['green',
    SHADOW +
    '<path fill="url(#g-leaf)" d="M18 72C38 52 62 52 80 64C98 52 122 52 142 72V82C122 68 98 68 80 78C62 68 38 68 18 82Z"/>' +
    '<path fill="url(#g-pine)" d="M16 98C38 78 62 78 80 90C98 78 122 78 144 98V112C122 98 98 98 80 108C62 98 38 98 16 112Z"/>' +
    '<path fill="url(#g-leaf)" d="M42 54C37 44 40 36 46 39C49 43 47 50 44 55ZM46 54C50 45 57 42 59 47C57 52 51 55 46 54ZM104 52C99 42 102 34 108 37C111 41 109 48 106 53ZM108 52C113 43 120 40 121 45C119 50 113 53 108 52Z"/>' +
    '<circle cx="78" cy="44" r="4" fill="url(#g-gold)" stroke="none"/><circle cx="78" cy="44" r="1.5" fill="#fff9e2" stroke="none"/>'
  ],
  'tea-terrace': ['green',
    '<path fill="url(#g-leaf)" d="M16 114C56 96 104 96 144 114V124H16Z"/>' +
    '<path fill="url(#g-pine)" d="M22 92C58 76 102 76 138 92V102C102 88 58 88 22 102Z"/>' +
    '<path fill="url(#g-leaf)" d="M30 70C62 56 98 56 130 70V80C98 68 62 68 30 80Z"/>' +
    '<path fill="url(#g-thatch)" d="M84 42L114 20L144 42C124 38 104 38 84 42Z"/>' +
    '<path d="M94 41V60M134 41V60M68 50C64 42 68 34 73 28M76 48C80 40 76 32 72 26" stroke="#6c593c" stroke-width="1.35"/>'
  ],

  // === 山水 ===
  water: ['water',
    '<path fill="url(#g-leaf)" fill-opacity=".68" d="M16 66C36 52 56 50 66 56C46 66 32 74 16 80Z"/>' +
    '<path fill="url(#g-leaf)" fill-opacity=".62" d="M100 72C118 62 134 62 146 68V92C128 90 112 84 100 72Z"/>' +
    '<path fill="url(#g-water)" d="M72 28C96 36 108 50 96 64C84 78 52 84 48 98C44 112 72 118 118 116C130 115 138 118 140 122C110 129 48 130 24 114C12 104 18 88 42 74C66 60 80 48 64 34Z"/>' +
    '<path d="M78 44C86 52 78 62 62 72C42 84 32 96 42 106C56 116 88 116 116 112M68 92C80 96 96 96 112 92" stroke="#eefaf7" stroke-width="1.2" opacity=".82"/>' +
    '<path fill="url(#g-stone)" d="M108 46C116 38 128 40 132 48L114 52Z"/>' +
    '<path fill="url(#g-petal)" d="M84 56C88 52 94 54 91 59C88 61 84 59 84 56ZM52 94C57 90 63 93 60 98C56 100 52 98 52 94ZM96 106C101 102 107 105 104 110C100 112 96 110 96 106Z"/>'
  ],
  stone: ['stone',
    SHADOW +
    '<path fill="url(#g-stone)" d="M22 112L36 64C44 48 62 40 78 44L96 64L114 112Z"/>' +
    '<path fill="url(#g-stone)" d="M84 114L104 76C112 68 126 70 134 80L144 114Z"/>' +
    '<path fill="#7a9368" stroke="none" opacity=".55" d="M38 64C46 50 62 44 76 47C70 56 58 63 38 64Z"/>' +
    '<path d="M40 66L54 92L24 110M54 92L94 66M66 50L75 76M106 78L116 102L142 112" stroke="#535c4f" stroke-width="1.2" opacity=".72"/>'
  ],
  terraces: ['water',
    '<path fill="url(#g-water)" d="M26 42C62 56 98 56 134 40V56C98 72 62 72 26 56Z"/>' +
    '<path fill="url(#g-water)" d="M20 68C60 84 100 84 140 66V84C100 102 60 102 20 84Z"/>' +
    '<path fill="url(#g-water)" d="M16 96C58 114 102 114 144 94V114C102 132 58 132 16 114Z"/>' +
    '<path fill="url(#g-leaf)" stroke="none" opacity=".5" d="M26 52C62 66 98 66 134 50V57C98 73 62 73 26 57ZM20 79C60 95 100 95 140 77V85C100 103 60 103 20 85ZM16 108C58 126 102 126 144 106V115C102 133 58 133 16 115Z"/>' +
    '<path d="M46 47V37M78 52V42M112 46V36M42 75V64M78 80V69M116 74V63M52 104V94M92 106V96" stroke="#4d7b52" stroke-width="1.35"/>'
  ],
  cascade: ['water',
    '<path fill="url(#g-stone)" d="M18 116L34 34L62 24V116ZM98 24L126 34L142 116H98Z"/>' +
    '<path fill="url(#g-pine)" d="M24 38C32 26 48 24 58 32C48 39 34 41 24 38ZM102 32C112 24 128 26 136 38C126 41 112 39 102 32Z"/>' +
    '<path fill="url(#g-water)" d="M62 28H98L94 56H66ZM64 58H96L102 86H58ZM56 88H104L112 116H48Z"/>' +
    '<path d="M72 32V52M84 34V54M70 62V82M88 62V82M66 92V112M92 92V112" stroke="#ffffff" stroke-width="1.3" opacity=".75"/>' +
    '<ellipse cx="80" cy="118" rx="44" ry="9" fill="url(#g-water)" fill-opacity=".8"/>'
  ],
  qianmo: ['ochre',
    '<rect x="20" y="24" width="120" height="100" rx="8" fill="url(#g-leaf)" fill-opacity=".42"/>' +
    '<path fill="url(#g-thatch)" d="M20 46H140V60H20ZM52 24H66V124H52ZM96 24H110V124H96ZM20 90H140V104H20Z"/>' +
    '<path d="M20 46H140M20 60H140M20 90H140M20 104H140M52 24V124M66 24V124M96 24V124M110 24V124" stroke="#6f6548" stroke-width="1.25"/>' +
    '<rect fill="url(#g-stone)" x="50" y="88" width="18" height="18" rx="2"/>' +
    '<path d="M30 74H44M74 74H88M118 74H132M30 36H44M74 36H88" stroke="#4f7c51" stroke-width="1.2" opacity=".7"/>'
  ],
  'shore-ice': ['water',
    '<ellipse cx="80" cy="96" rx="62" ry="26" fill="url(#g-water)" fill-opacity=".72"/>' +
    '<path fill="url(#g-stone)" d="M22 66C36 44 62 36 92 40C114 43 132 52 140 66C116 60 88 62 60 66C44 68 32 69 22 66Z"/>' +
    '<path fill="url(#g-ivory)" d="M24 66C46 56 76 54 106 58C122 60 132 63 138 69L122 79L102 72L82 86L58 76L36 83Z"/>' +
    '<path fill="url(#g-ivory)" d="M52 97L72 91L80 101L60 107ZM96 95L118 90L124 100L104 105Z"/>' +
    '<path d="M36 67L56 64M86 64L112 67M34 111C64 106 96 115 128 109" stroke="#5b9196" stroke-width="1.15" opacity=".78"/>'
  ],
  'echo-pool': ['water',
    '<path fill="url(#g-stone)" d="M20 92C24 44 50 26 80 24C110 26 136 44 140 92C114 70 46 70 20 92Z"/>' +
    '<path fill="url(#g-water)" d="M24 96C58 122 102 122 136 96C110 80 50 80 24 96Z"/>' +
    '<ellipse cx="80" cy="99" rx="18" ry="6" fill="none" stroke="#eefaf7" stroke-width="1.25"/>' +
    '<ellipse cx="80" cy="99" rx="34" ry="11" fill="none" stroke="#53938f" stroke-width="1.1" opacity=".75"/>' +
    '<path fill="url(#g-leaf)" d="M106 94C111 85 120 87 121 94C118 99 110 99 106 94Z"/>' +
    '<circle cx="116" cy="90" r="1.2" fill="#253129" stroke="none"/>'
  ],

  // === 器用与胜景 ===
  cloth: ['water',
    SHADOW +
    '<path fill="url(#g-stone)" d="M22 98L48 70H124L142 98L120 118H38Z"/>' +
    '<path fill="url(#g-indigo)" d="M56 76C68 62 96 62 108 72L102 94C84 96 68 94 56 84Z"/>' +
    '<path fill="url(#g-wood)" d="M62 48L92 26L100 34L72 58Z"/>' +
    '<path d="M28 100H134M56 102L64 110M80 102L88 110M104 102L112 110" stroke="#4f584d" stroke-width="1.15" opacity=".7"/>'
  ],
  wheel: ['water',
    '<path d="M22 132C58 122 102 132 140 124" stroke="#599893" stroke-width="1.5"/>' +
    '<circle cx="80" cy="74" r="46" fill="none" stroke="url(#g-wood)" stroke-width="6"/>' +
    '<circle cx="80" cy="74" r="46"/><circle cx="80" cy="74" r="38"/><circle cx="80" cy="74" r="8" fill="url(#g-wood)"/>' +
    '<path d="M80 28V66M80 82V120M34 74H72M88 74H126M48 42L74 68M86 80L112 106M48 106L74 80M86 68L112 42" stroke="#7d5938" stroke-width="1.8"/>' +
    '<g fill="url(#g-bamboo)">' +
    '<rect x="70" y="18" width="20" height="9" rx="2"/><rect x="122" y="64" width="9" height="20" rx="2"/><rect x="70" y="121" width="20" height="9" rx="2"/><rect x="29" y="64" width="9" height="20" rx="2"/>' +
    '</g>'
  ],
  waterwork: ['water',
    '<path fill="url(#g-wood)" d="M46 68H54V118H46ZM92 80H100V128H92Z"/>' +
    '<path fill="url(#g-bamboo)" d="M20 46L124 74L140 62L36 34Z"/>' +
    '<path fill="url(#g-bamboo)" d="M20 46V60L124 88V74Z"/>' +
    '<path fill="url(#g-water)" stroke="none" opacity=".82" d="M32 45L124 70L131 64L38 39Z"/>' +
    '<path d="M36 118H62M82 128H110M124 82C128 96 132 108 136 116M18 112C38 106 58 114 78 110M102 118C118 113 132 119 144 116" stroke="#53938f" stroke-width="1.4"/>'
  ],
  liubo: ['ochre',
    SHADOW +
    '<rect x="26" y="30" width="108" height="86" rx="4" fill="url(#g-wood)"/>' +
    '<rect x="36" y="40" width="88" height="66" rx="2" fill="url(#g-thatch)"/>' +
    '<rect x="66" y="62" width="28" height="22" fill="url(#g-clay)"/>' +
    '<path d="M36 66H52V56H62M124 66H108V56H98M36 82H52V92H62M124 82H108V92H98M76 40V52H68M84 106V94H92" stroke="#4d3b28" stroke-width="1.4"/>' +
    '<circle cx="46" cy="49" r="3.6" fill="#2c332d" stroke="none"/><circle cx="114" cy="97" r="3.6" fill="#fffdf7" stroke-width="1.1"/>' +
    '<path d="M48 128L70 120M72 129L94 121M96 128L118 120" stroke="#7d5c3b" stroke-width="2.1"/>'
  ],
  bridge: ['ochre',
    '<path d="M16 116C52 108 98 122 144 112" stroke="#5e9994" stroke-width="1.4" opacity=".65"/>' +
    '<path fill="url(#g-wood)" d="M18 90L94 48L142 70L66 114Z"/>' +
    '<path d="M20 70L94 30L142 52M20 70V90M54 52V72M94 30V48M142 52V70M66 94V114M106 72V92M20 70L66 94L142 52" stroke="#6c4b30" stroke-width="1.8"/>' +
    '<path d="M35 82L81 106M52 72L98 96M69 62L115 86M86 53L131 77" stroke="#573d27" stroke-width="1.15" opacity=".72"/>'
  ],
  hive: ['ochre',
    SHADOW +
    '<path fill="url(#g-wood)" d="M40 34C64 20 96 20 120 34V114C96 128 64 128 40 114Z"/>' +
    '<ellipse cx="80" cy="34" rx="40" ry="12" fill="url(#g-thatch)"/>' +
    '<rect x="72" y="90" width="16" height="16" rx="4" fill="#3a2c1e"/>' +
    '<path fill="url(#g-gold)" opacity=".85" d="M60 58L70 52L80 58V70L70 76L60 70ZM80 58L90 52L100 58V70L90 76L80 70Z"/>' +
    '<ellipse cx="24" cy="48" rx="8" ry="5" fill="url(#g-gold)"/>' +
    '<path d="M22 43V53M26 44V52M19 42C14 33 22 30 25 38M25 42C31 33 36 37 30 43" stroke="#3c3428" stroke-width="1.2"/>'
  ],
  jar: ['ochre',
    SHADOW +
    '<path fill="url(#g-clay)" d="M54 34C68 26 92 26 106 34L100 49C126 68 128 104 105 117C88 126 72 126 55 117C32 104 34 68 60 49Z"/>' +
    '<ellipse cx="80" cy="34" rx="26" ry="7" fill="url(#g-wood)"/>' +
    '<ellipse cx="80" cy="34" rx="18" ry="4" fill="#5e3e28" stroke="none"/>' +
    '<path fill="#f7e4cb" stroke="none" opacity=".32" d="M52 64C45 78 46 96 57 109C52 94 52 78 60 63Z"/>' +
    '<path d="M60 52C72 58 88 58 100 52M46 86C68 96 92 96 114 86" stroke="#6c462d" stroke-width="1.25" opacity=".7"/>'
  ],
  well: ['stone',
    SHADOW +
    '<path fill="url(#g-wood)" d="M32 30H39V114H32ZM121 30H128V114H121Z"/>' +
    '<path fill="url(#g-roof)" d="M20 32L80 12L140 32C112 28 48 28 20 32Z"/>' +
    '<path d="M80 28V68" stroke="#6f5839" stroke-width="1.6"/>' +
    '<path fill="url(#g-wood)" d="M69 68H91L88 84H72Z"/>' +
    '<path fill="url(#g-stone)" d="M28 92C56 76 104 76 132 92V116C104 130 56 130 28 116Z"/>' +
    '<ellipse cx="80" cy="92" rx="52" ry="13" fill="url(#g-water)"/>' +
    '<ellipse cx="80" cy="92" rx="44" ry="9" fill="none" stroke="#4f8986" stroke-width="1"/>' +
    '<path d="M54 103V123M80 106V126M106 103V123" stroke="#535c4f" stroke-width="1.15" opacity=".68"/>'
  ],
  mill: ['stone',
    SHADOW +
    '<path fill="url(#g-stone)" d="M24 84V104C54 126 106 126 136 104V84Z"/>' +
    '<ellipse cx="80" cy="84" rx="56" ry="16" fill="url(#g-stone)"/>' +
    '<path fill="url(#g-stone)" d="M36 56V78C60 94 100 94 124 78V56Z"/>' +
    '<ellipse cx="80" cy="56" rx="44" ry="13" fill="url(#g-ivory)"/>' +
    '<ellipse cx="80" cy="56" rx="8" ry="3.2" fill="#5e655a"/>' +
    '<path d="M80 54V28H116" stroke="#7c5737" stroke-width="3"/>' +
    '<path d="M46 66V80M64 70V84M96 70V84M114 66V80" stroke="#5d6558" stroke-width="1.1" opacity=".65"/>'
  ],
  basket: ['ochre',
    SHADOW +
    '<path d="M46 64V42C46 16 114 16 114 42V64" stroke="#7d5c38" stroke-width="2.6"/>' +
    '<path fill="url(#g-thatch)" d="M28 64L42 114C64 124 96 124 118 114L132 64Z"/>' +
    '<ellipse cx="80" cy="64" rx="52" ry="13" fill="url(#g-wood)"/>' +
    '<ellipse cx="80" cy="64" rx="44" ry="9" fill="#82603d" stroke="none"/>' +
    '<path d="M46 78L53 116M66 80L69 120M94 80L91 120M114 78L107 116M35 88C64 100 96 100 125 88M40 104C66 114 94 114 120 104" stroke="#6f5333" stroke-width="1.15" opacity=".72"/>'
  ],
  rack: ['ochre',
    SHADOW +
    '<path d="M30 120V30M130 120V30M18 38H142M22 120H38M122 120H138" stroke="#7c5938" stroke-width="2.4"/>' +
    '<path fill="url(#g-indigo)" d="M40 42L60 38L80 44L76 92H44Z"/>' +
    '<path fill="url(#g-fur-l)" d="M90 42L110 38L124 48L116 94H92Z"/>' +
    '<path d="M52 54V82M66 56V84M102 52V84M112 56V84" stroke="#45565f" stroke-width="1" opacity=".55"/>'
  ],
  house: ['ochre',
    SHADOW +
    '<path fill="url(#g-ivory)" d="M34 66H126V118H34Z"/>' +
    '<path fill="url(#g-thatch)" d="M18 70L80 24L142 70C114 64 46 64 18 70Z"/>' +
    '<path fill="url(#g-wood)" d="M64 82H96V118H64Z"/>' +
    '<rect x="42" y="78" width="14" height="14" fill="url(#g-clay)"/>' +
    '<rect x="104" y="78" width="14" height="14" fill="url(#g-clay)"/>' +
    '<path d="M80 82V118M34 66H126M26 118H134M46 50H114" stroke="#5f4a33" stroke-width="1.35"/>'
  ],
  boat: ['water',
    '<path d="M14 118C52 109 102 123 146 114M28 127C66 121 100 129 132 124" stroke="#5c9893" stroke-width="1.25" opacity=".65"/>' +
    '<path fill="url(#g-wood)" d="M16 84C58 102 104 102 144 82L124 112C94 124 64 124 34 110Z"/>' +
    '<path fill="url(#g-thatch)" d="M48 86L60 56C74 44 92 44 104 58L114 86Z"/>' +
    '<path d="M34 88C68 78 98 78 128 86M56 72H106M118 26L68 106" stroke="#5a3f28" stroke-width="1.8"/>'
  ],
  window: ['ochre',
    SHADOW +
    '<rect x="34" y="26" width="76" height="92" rx="2" fill="url(#g-water)" fill-opacity=".45"/>' +
    '<rect x="34" y="26" width="76" height="92" rx="2" fill="none" stroke="#6c4d31" stroke-width="3"/>' +
    '<path fill="url(#g-wood)" d="M40 32H104L132 82H68Z"/>' +
    '<path d="M56 32L76 82M72 32L92 82M88 32L108 82M84 82L70 116" stroke="#513924" stroke-width="1.45"/>'
  ],
  gate: ['ochre',
    SHADOW +
    '<path d="M22 116H138M36 116V34M124 116V34" stroke="#6b4d32" stroke-width="2.6"/>' +
    '<path fill="url(#g-bamboo)" d="M40 44L114 58V108L40 100Z"/>' +
    '<path d="M56 47V102M74 50V104M94 54V106M40 66H114M40 86H114" stroke="#59462d" stroke-width="1.5"/>' +
    '<path fill="url(#g-leaf)" d="M26 52C32 42 42 42 44 50C38 55 30 55 26 52ZM116 48C124 38 134 40 134 48C128 53 120 52 116 48Z"/>'
  ],
  herbs: ['green',
    '<path d="M22 30H138" stroke="#6b4c32" stroke-width="2.6"/>' +
    '<path fill="url(#g-ivory)" d="M48 56C40 64 41 75 48 80C55 75 56 64 48 56ZM48 78C41 86 42 97 48 103C54 97 55 86 48 78Z"/>' +
    '<path d="M48 30V56M80 30V102M114 30V52" stroke="#5f5842" stroke-width="1.6"/>' +
    '<path fill="url(#g-leaf)" d="M80 54C70 50 66 57 73 63C76 64 79 60 80 54ZM80 68C90 64 94 71 87 77C84 78 81 74 80 68ZM80 82C70 78 66 85 73 91C76 92 79 88 80 82Z"/>' +
    '<path fill="url(#g-lacquer)" d="M114 50C102 68 104 94 114 108C124 94 126 68 114 50Z"/>' +
    '<circle cx="109" cy="68" r="2.2" fill="#ffe2c8" stroke="none" opacity=".6"/>'
  ],
  axe: ['ochre',
    SHADOW +
    '<path fill="url(#g-wood)" d="M38 72C66 64 94 64 122 72V118C94 124 66 124 38 118Z"/>' +
    '<ellipse cx="80" cy="72" rx="42" ry="9" fill="url(#g-thatch)"/>' +
    '<path d="M74 74L104 24" stroke="#7c5736" stroke-width="3.2"/>' +
    '<path fill="url(#g-slate)" d="M88 38L124 47L113 69L84 58Z"/>' +
    '<path d="M121 48L111 67" stroke="#e4ebe5" stroke-width="1.3" opacity=".8"/>'
  ],
  loom: ['ochre',
    SHADOW +
    '<path d="M18 114H92M28 114V44M82 114V34M28 68H82M18 86H88" stroke="#755233" stroke-width="2.3"/>' +
    '<path fill="url(#g-fur-l)" d="M32 54L78 40V84H32Z" opacity=".82"/>' +
    '<path d="M40 52L54 84M52 48L66 84M64 44L76 84" stroke="#857458" stroke-width="1.1"/>' +
    '<path fill="url(#g-wood)" d="M42 78H68L73 83L68 88H42L37 83Z"/>' +
    '<path d="M98 114H142M120 114V86M104 114V98" stroke="#6b4a2e" stroke-width="2.1"/>' +
    '<circle cx="122" cy="70" r="20" fill="none" stroke="url(#g-wood)" stroke-width="3.2"/>' +
    '<circle cx="122" cy="70" r="20"/>' +
    '<path d="M122 50V90M102 70H142M108 56L136 84M108 84L136 56" stroke="#755233" stroke-width="1.2"/>' +
    '<circle cx="122" cy="70" r="3.5" fill="url(#g-wood)"/>' +
    '<path d="M104 98L94 94M104 98L118 82" stroke="#8c795b" stroke-width="1.15"/>'
  ],
  carpenter: ['ochre',
    SHADOW +
    '<path fill="url(#g-wood)" d="M22 68H138V77H22ZM34 77H43V116H34ZM117 77H126V116H117Z"/>' +
    '<path fill="url(#g-clay)" d="M46 54H108V68H46Z"/>' +
    '<path d="M56 54V68M98 54V68" stroke="#4f3824" stroke-width="1.5"/>' +
    '<path d="M36 96C48 86 60 90 66 98C72 106 84 104 92 94C100 84 112 88 122 98" stroke="#c89f69" stroke-width="2.2"/>'
  ],
  'li-pottery': ['ochre',
    SHADOW +
    '<path fill="url(#g-clay)" d="M32 40H94L88 64C98 86 88 116 74 116L68 88H58L52 116C38 116 28 86 38 64Z"/>' +
    '<ellipse cx="63" cy="40" rx="31" ry="7" fill="url(#g-wood)"/>' +
    '<path fill="url(#g-slate)" d="M100 50H138L130 72H108ZM115 72H123V110H115ZM102 110H136V116H102Z"/>' +
    '<path d="M42 64C54 70 72 70 84 64M106 58H132" stroke="#4d3a2c" stroke-width="1.1" opacity=".68"/>'
  ],
  hut: ['ochre',
    SHADOW +
    '<path d="M36 68V116M124 68V116M28 110H132" stroke="#785636" stroke-width="2.4"/>' +
    '<path fill="url(#g-thatch)" d="M18 70L80 24L142 70C112 64 48 64 18 70Z"/>' +
    '<path fill="url(#g-clay)" d="M90 88C98 82 108 82 112 94C112 106 106 110 96 110C88 110 86 98 90 88Z"/>' +
    '<path d="M44 50H116M58 38H102M95 82H106" stroke="#6c5234" stroke-width="1.25" opacity=".7"/>'
  ],
  plow: ['ochre',
    SHADOW +
    '<path d="M22 94C58 96 86 78 106 56L134 50M106 56C116 38 130 36 138 44C140 50 134 58 124 60M44 94L30 46" stroke="#795434" stroke-width="3.2"/>' +
    '<path fill="url(#g-slate)" d="M50 92L38 114L76 114L66 88Z"/>' +
    '<path d="M42 112L72 112" stroke="#e4ebe5" stroke-width="1.2" opacity=".75"/>'
  ],
  fou: ['ochre',
    SHADOW +
    '<path fill="url(#g-wood)" d="M28 92H102V99H28ZM40 99H47V116H40ZM83 99H90V116H83Z"/>' +
    '<path fill="url(#g-clay)" d="M52 68H82C92 80 86 92 67 92C48 92 42 80 52 68Z"/>' +
    '<path fill="url(#g-clay)" d="M108 70H134C144 90 136 114 121 114C106 114 98 90 108 70Z"/>' +
    '<path d="M98 52L126 78M112 86C118 90 124 90 130 86" stroke="#6c472d" stroke-width="1.9"/>'
  ],
  skiff: ['water',
    '<path d="M14 120C48 112 86 124 122 116C134 114 142 116 146 118M30 128C66 122 102 129 132 124" stroke="#5b9792" stroke-width="1.3"/>' +
    '<path d="M126 92C127 76 126 62 132 58C136 56 139 59 139 65" stroke="#6a4d30" stroke-width="1.7"/>' +
    '<rect x="133" y="65" width="11" height="14" rx="4" fill="url(#g-gold)"/>' +
    '<path fill="url(#g-thatch)" d="M36 90L40 76H52L55 90Z"/>' +
    '<path fill="url(#g-wood)" d="M16 88C58 106 102 106 142 84L124 112C94 124 64 124 32 108Z"/>' +
    '<path fill="url(#g-thatch)" d="M46 92C56 58 88 54 102 92Z"/>' +
    '<path d="M54 74H94M64 62C66 72 66 82 64 90M84 62C86 72 86 82 84 90M116 28L66 108" stroke="#5a3f28" stroke-width="1.65"/>'
  ],
  alcove: ['ochre',
    SHADOW +
    '<rect x="28" y="38" width="104" height="80" rx="2" fill="url(#g-ivory)"/>' +
    '<path fill="url(#g-bamboo)" d="M36 42L72 52V114L36 118Z"/>' +
    '<path d="M48 46V116M60 49V115" stroke="#5a472d" stroke-width="1.3"/>' +
    '<path fill="url(#g-stone)" d="M84 86H118V116H84Z"/>' +
    '<path fill="url(#g-fire)" d="M95 86C96 72 102 66 106 74C110 80 107 88 101 89C96 89 94 87 95 86Z"/>'
  ],
  slips: ['ochre',
    SHADOW +
    '<rect x="28" y="34" width="104" height="80" rx="4" fill="url(#g-thatch)"/>' +
    '<path d="M43 34V114M58 34V114M73 34V114M88 34V114M103 34V114M118 34V114" stroke="#7c633b" stroke-width="1.2"/>' +
    '<path d="M22 50H138M22 98H138" stroke="#6c4e32" stroke-width="2"/>' +
    '<path d="M50 44V86M65 56V90M80 42V82M95 48V88M110 44V76" stroke="#3c463d" stroke-width="1.25" stroke-dasharray="3 3"/>'
  ],
  'ear-cup': ['blossom',
    '<path d="M16 112C48 102 88 118 144 106M30 121C66 114 98 123 130 117" stroke="#5b9792" stroke-width="1.25" opacity=".72"/>' +
    '<path fill="url(#g-slate)" d="M40 72C40 94 58 104 80 104C102 104 120 94 120 72Z"/>' +
    '<path fill="url(#g-slate)" d="M40 66C24 58 20 72 30 82C35 86 42 84 46 80Z"/>' +
    '<path fill="url(#g-slate)" d="M120 66C136 58 140 72 130 82C125 86 118 84 114 80Z"/>' +
    '<ellipse cx="80" cy="70" rx="40" ry="17" fill="url(#g-slate)"/>' +
    '<ellipse cx="80" cy="70" rx="33" ry="12" fill="url(#g-lacquer)"/>' +
    '<path d="M28 68C32 64 38 66 42 70M132 68C128 64 122 66 118 70" stroke="#e4b870" stroke-width="1.2" opacity=".82"/>' +
    '<path fill="url(#g-petal)" d="M64 71C69 65 76 67 74 73C70 75 64 74 64 71ZM88 68C93 63 99 66 96 71C92 73 88 71 88 68Z"/>'
  ],
  guqin: ['ochre',
    SHADOW +
    '<path fill="url(#g-stone)" d="M18 116C20 100 32 94 54 94H106C128 94 140 102 142 116C116 121 44 121 18 116Z"/>' +
    '<path fill="url(#g-leaf)" stroke="none" opacity=".55" d="M24 102C32 95 44 95 52 98C42 102 32 104 24 102ZM116 98C124 95 134 97 138 103C130 104 122 102 116 98Z"/>' +
    '<path fill="url(#g-wood)" d="M40 80H47V96H40ZM113 80H120V96H113Z"/>' +
    '<path fill="url(#g-lacquer)" d="M22 68C44 58 96 60 132 64L138 76C96 84 44 84 22 78Z"/>' +
    '<path d="M32 68H128M32 71H128M32 74H128" stroke="#f5e6c8" stroke-width=".9" opacity=".84"/>' +
    '<circle cx="48" cy="65" r="1.2" fill="#f7e8be" stroke="none"/><circle cx="68" cy="64.5" r="1.2" fill="#f7e8be" stroke="none"/><circle cx="88" cy="64.5" r="1.2" fill="#f7e8be" stroke="none"/><circle cx="108" cy="65" r="1.2" fill="#f7e8be" stroke="none"/>'
  ],
  tallies: ['blossom',
    '<path d="M18 44C58 26 102 28 142 48" stroke="#75523b" stroke-width="2.5"/>' +
    '<path fill="url(#g-petal)" d="M30 37C35 28 45 28 46 35C42 40 34 40 30 37ZM120 39C126 30 135 32 134 39C129 43 123 43 120 39Z"/>' +
    '<path d="M54 37V60M84 35V62M112 41V64" stroke="#6c593c" stroke-width="1.35"/>' +
    '<rect x="44" y="60" width="20" height="44" rx="3" fill="url(#g-thatch)"/>' +
    '<rect x="74" y="62" width="20" height="48" rx="3" fill="url(#g-thatch)"/>' +
    '<rect x="102" y="64" width="20" height="44" rx="3" fill="url(#g-thatch)"/>' +
    '<path d="M54 70V94M84 72V98M112 74V96" stroke="#8b5a3c" stroke-width="1.15" stroke-dasharray="3 3"/>'
  ],
  pavilion: ['ochre',
    SHADOW +
    '<path fill="url(#g-stone)" d="M22 112H138V122H22Z"/>' +
    '<path d="M38 62V112M66 60V112M94 60V112M122 62V112M38 96H122" stroke="#6f4d31" stroke-width="2.2"/>' +
    '<path fill="url(#g-thatch)" d="M16 66L80 20L144 66C114 58 46 58 16 66Z"/>' +
    '<circle cx="80" cy="18" r="3.5" fill="url(#g-clay)"/>' +
    '<rect x="70" y="96" width="20" height="16" fill="url(#g-stone)"/>'
  ],
  raft: ['water',
    '<path d="M16 116C54 106 96 122 144 112M30 126C68 119 102 128 134 123" stroke="#5b9792" stroke-width="1.25" opacity=".68"/>' +
    '<path fill="url(#g-bamboo)" d="M20 90L116 84L140 72L134 88L114 100L22 104Z"/>' +
    '<path d="M22 96L115 90L137 78M46 89V102M78 87V100M108 85V99" stroke="#596d40" stroke-width="1.25"/>' +
    '<path fill="url(#g-thatch)" d="M52 88L56 68H74L78 88Z"/>' +
    '<path d="M106 85V42C114 36 122 38 124 46" stroke="#6c4e32" stroke-width="1.9"/>' +
    '<rect x="116" y="46" width="14" height="18" rx="4" fill="url(#g-gold)"/>'
  ],
  'tea-shelter': ['ochre',
    SHADOW +
    '<path d="M34 54V114M126 54V114M24 114H136" stroke="#6d4c31" stroke-width="2.4"/>' +
    '<path fill="url(#g-thatch)" d="M16 56L80 18L144 56C114 48 46 48 16 56Z"/>' +
    '<path fill="url(#g-clay)" d="M62 80C74 72 86 72 98 80L94 112C84 117 76 117 66 112Z"/>' +
    '<path d="M74 70C70 60 76 54 74 48M84 70C88 60 82 54 84 48M110 54V70" stroke="#7d8a84" stroke-width="1.25"/>' +
    '<circle cx="110" cy="76" r="6.5" fill="url(#g-gold)"/>'
  ],
  sundial: ['stone',
    SHADOW +
    '<path fill="url(#g-stone)" d="M58 96H102V122H58ZM26 118H134V124H26Z"/>' +
    '<path fill="url(#g-stone)" d="M32 76V88C58 108 102 108 128 88V76Z"/>' +
    '<ellipse cx="80" cy="76" rx="48" ry="18" fill="url(#g-ivory)"/>' +
    '<path d="M80 76L64 32" stroke="#7c5b34" stroke-width="2.6"/>' +
    '<path d="M80 76L106 82" stroke="#535d52" stroke-width="1.6" opacity=".55"/>' +
    '<path d="M46 76H54M106 76H114M80 62V68M80 86V92M56 66L62 70M104 66L98 70" stroke="#5a6357" stroke-width="1.1"/>'
  ],
  'wine-cellar': ['green',
    '<path fill="url(#g-pine)" d="M84 30C98 18 120 18 138 28C130 36 106 38 84 30Z"/>' +
    '<path d="M138 28L144 48" stroke="#6c4d32" stroke-width="2.2"/>' +
    '<path fill="url(#g-leaf)" d="M16 114C34 86 64 74 98 78C120 80 136 92 144 114Z"/>' +
    '<path fill="url(#g-stone)" d="M18 96L54 78L62 90L24 106Z"/>' +
    '<path fill="url(#g-clay)" d="M44 76C54 70 64 70 74 76C80 90 78 106 72 114H46C40 106 38 90 44 76Z"/>' +
    '<path fill="url(#g-lacquer)" d="M47 72C55 68 63 68 71 72L68 80H50Z"/>' +
    '<path fill="url(#g-clay)" d="M80 72C91 66 101 66 112 72C118 86 116 106 110 114H82C76 106 74 86 80 72Z"/>' +
    '<path fill="url(#g-lacquer)" d="M83 68C92 64 100 64 109 68L106 76H86Z"/>' +
    '<path fill="url(#g-lacquer)" d="M122 62H128V114H122Z"/>' +
    '<path fill="url(#g-thatch)" d="M114 68H136V76H114Z"/>' +
    '<path d="M16 114H144M59 58C56 50 61 44 59 38M96 54C100 46 95 40 97 34" stroke="#6b5b42" stroke-width="1.2" opacity=".75"/>'
  ],
  'spirit-niche': ['stone',
    SHADOW +
    '<path fill="url(#g-stone)" d="M40 88H120V120H40ZM50 54H110V88H50Z"/>' +
    '<path fill="url(#g-roof)" d="M30 56L80 24L130 56Z"/>' +
    '<path fill="#3f4841" d="M64 88V66C72 56 88 56 96 66V88Z"/>' +
    '<path fill="url(#g-gold)" d="M74 74H86L83 82H77Z"/>' +
    '<path d="M80 62V74" stroke="#d5c89b" stroke-width="1.2"/>' +
    '<circle cx="36" cy="40" r="3.5" fill="url(#g-gold)" stroke="none"/><circle cx="124" cy="44" r="3" fill="url(#g-gold)" stroke="none"/><circle cx="114" cy="26" r="2.5" fill="url(#g-gold)" stroke="none"/>'
  ],
  'celadon-cache': ['water',
    SHADOW +
    '<path fill="url(#g-stone)" d="M24 76H118V116H24Z"/>' +
    '<path fill="url(#g-stone)" d="M24 76L44 40L128 48L118 76Z"/>' +
    '<path fill="url(#g-thatch)" stroke="none" opacity=".7" d="M34 74L48 52L116 58L108 74Z"/>' +
    '<path fill="url(#g-water)" d="M52 58C58 53 65 55 71 52C77 55 84 53 90 58C88 70 81 76 71 76C61 76 54 70 52 58Z"/>' +
    '<path fill="url(#g-water)" d="M64 76H78V81H64Z"/>' +
    '<path d="M58 60C62 66 67 68 71 68C75 68 80 66 84 60M56 96H88" stroke="#486864" stroke-width="1.2"/>' +
    '<path fill="url(#g-clay)" d="M122 104H142V116H122Z"/>'
  ],
  'wind-chimes': ['green',
    '<path d="M28 122V30M132 122V30M18 36H142M28 56L50 36M132 56L110 36M20 122H140" stroke="#6c5134" stroke-width="2.3"/>' +
    '<path d="M52 36V50M68 36V50M84 36V50M100 36V50M116 36V50" stroke="#7c7358" stroke-width="1.15"/>' +
    '<g fill="url(#g-bamboo)">' +
    '<rect x="48" y="50" width="8" height="48" rx="2"/><rect x="64" y="50" width="8" height="42" rx="2"/><rect x="80" y="50" width="8" height="36" rx="2"/><rect x="96" y="50" width="8" height="30" rx="2"/><rect x="112" y="50" width="8" height="24" rx="2"/>' +
    '</g>'
  ],
  shrine: ['green',
    SHADOW +
    '<path fill="url(#g-stone)" d="M22 106H138V120H22ZM36 92H124V106H36ZM70 50H90V92H70Z"/>' +
    '<path fill="url(#g-pine)" d="M24 44C14 28 38 20 56 22C68 12 92 12 104 22C122 20 146 28 136 44C116 54 44 54 24 44Z"/>' +
    '<path fill="url(#g-lacquer)" d="M40 72H52V92H40ZM108 72H120V92H108Z"/>' +
    '<path fill="url(#g-stone)" d="M46 64L53 72H39ZM114 64L121 72H107Z"/>' +
    '<path d="M76 58V84M84 58V84" stroke="#535c4f" stroke-width="1.2"/>'
  ],
  study: ['water',
    SHADOW +
    '<path fill="url(#g-water)" d="M56 104H106V120H56Z"/>' +
    '<path fill="url(#g-wood)" d="M36 92H124V100H36Z"/>' +
    '<path d="M42 60V92M64 60V92M96 60V92M118 60V92M48 100V122M112 100V122" stroke="#6c4d32" stroke-width="2.1"/>' +
    '<path fill="url(#g-roof)" d="M18 56L80 22L142 56L124 64L80 40L36 64Z"/>' +
    '<path d="M18 110L56 106M106 114H142" stroke="#599893" stroke-width="1.4"/>'
  ],
  'indoor-hearth': ['ochre',
    '<ellipse cx="80" cy="108" rx="54" ry="18" fill="url(#g-stone)"/>' +
    '<ellipse cx="80" cy="106" rx="38" ry="12" fill="url(#g-slate)"/>' +
    '<path d="M36 110L80 24L124 110M80 24V64" stroke="#6c4b30" stroke-width="2.6"/>' +
    '<path fill="url(#g-slate)" d="M62 66C74 58 86 58 98 66L94 90C84 96 76 96 66 90Z"/>' +
    '<path fill="url(#g-fire)" d="M70 106C72 90 77 82 80 88C83 80 88 90 90 106C84 111 76 111 70 106Z"/>'
  ],
  'apothecary-cabinet': ['ochre',
    SHADOW +
    '<rect x="28" y="26" width="104" height="96" rx="4" fill="url(#g-wood)"/>' +
    '<path d="M28 50H132M28 74H132M28 98H132M54 26V122M80 26V122M106 26V122" stroke="#533a24" stroke-width="1.35"/>' +
    '<g fill="url(#g-gold)" stroke="#533a24" stroke-width=".9">' +
    '<circle cx="41" cy="38" r="2.6"/><circle cx="67" cy="38" r="2.6"/><circle cx="93" cy="38" r="2.6"/><circle cx="119" cy="38" r="2.6"/>' +
    '<circle cx="41" cy="62" r="2.6"/><circle cx="67" cy="62" r="2.6"/><circle cx="93" cy="62" r="2.6"/><circle cx="119" cy="62" r="2.6"/>' +
    '<circle cx="41" cy="86" r="2.6"/><circle cx="67" cy="86" r="2.6"/><circle cx="93" cy="86" r="2.6"/><circle cx="119" cy="86" r="2.6"/>' +
    '<circle cx="41" cy="110" r="2.6"/><circle cx="67" cy="110" r="2.6"/><circle cx="93" cy="110" r="2.6"/><circle cx="119" cy="110" r="2.6"/>' +
    '</g>'
  ]
};

// 按具体词条 ID 提供专属图谱，实现全图鉴 117 项一物一画
const ENTRY_ICONS = {
  ox: ['ochre',
    SHADOW +
    '<path fill="#91643c" d="M55 86L51 118H57L62 88Z"/>' +
    '<path fill="#91643c" d="M89 85L92 118H98L96 86Z"/>' +
    '<path d="M32 62C22 68 20 84 23 102" stroke="#7c5634" stroke-width="2"/>' +
    '<path fill="#5d3f25" d="M21 100C18 106 20 112 25 111C28 107 26 101 21 100Z"/>' +
    '<path fill="url(#g-fur)" d="M32 66C32 51 44 46 64 47C76 47 84 40 94 42C102 44 107 52 111 55L115 51C121 47 129 48 133 56L140 70C142 75 139 82 132 83L120 81C115 84 111 88 106 88L104 119H98L95 88C83 91 66 91 54 87L46 119H40L43 86C35 82 32 75 32 66Z"/>' +
    '<path fill="url(#g-fur-l)" stroke="none" opacity=".76" d="M127 72C132 70 138 71 139 76C138 81 131 82 126 79Z"/>' +
    '<path fill="url(#g-fur-l)" stroke="none" opacity=".55" d="M54 84C68 88 83 88 95 85C86 81 68 81 54 84Z"/>' +
    '<path fill="#a37449" d="M111 55C105 56 102 61 106 63C110 64 114 60 114 56Z"/>' +
    '<path d="M115 50C110 38 103 31 95 33C100 36 106 42 111 51M123 49C131 37 140 34 146 39C140 41 133 45 127 53" stroke="#645542" stroke-width="2.4"/>' +
    '<path d="M108 79C113 85 117 85 121 80" stroke="#7c5634" stroke-width="1.2"/>' +
    '<circle cx="124" cy="61" r="2.1" fill="#252b26" stroke="none"/><circle cx="124.7" cy="60.3" r=".65" fill="#fff" stroke="none"/>' +
    '<circle cx="134.5" cy="76" r="1.4" fill="#4f3627" stroke="none"/>' +
    '<path d="M40 119H46M51 118H57M92 118H98M98 119H104" stroke="#453629" stroke-width="2.2"/>'
  ],
  chicken: ['ochre',
    SHADOW +
    '<path d="M72 98L69 119M84 97L87 119M63 119H76M80 119H94" stroke="#b88438" stroke-width="1.8"/>' +
    '<path fill="url(#g-pine)" d="M54 72C34 52 24 44 20 56C28 57 36 63 44 74ZM50 76C30 63 19 62 19 72C28 73 38 77 48 82Z"/>' +
    '<path fill="url(#g-fur)" d="M46 78C46 62 60 54 78 58C88 60 94 53 96 42C98 34 106 34 111 40C114 45 113 52 109 56C106 64 107 76 102 86C94 98 76 102 62 96C51 92 46 86 46 78Z"/>' +
    '<path fill="url(#g-gold)" d="M62 72C72 64 86 66 94 76C86 86 72 88 60 80Z"/>' +
    '<path fill="url(#g-lacquer)" d="M98 37C95 29 101 25 104 31C107 24 113 27 112 34C116 32 118 37 113 40Z"/>' +
    '<path fill="url(#g-lacquer)" d="M111 50C115 54 115 61 110 61C107 58 108 53 111 50Z"/>' +
    '<path fill="url(#g-gold)" d="M112 43L122 47L111 50Z"/>' +
    '<circle cx="106" cy="43" r="1.9" fill="#232925" stroke="none"/><circle cx="106.6" cy="42.4" r=".6" fill="#fff" stroke="none"/>'
  ],
  'hen-chicks': ['ochre',
    SHADOW +
    '<path d="M58 96L56 116M68 96L70 116M51 116H62M65 116H75" stroke="#a67936" stroke-width="1.6"/>' +
    '<path fill="url(#g-fur)" d="M26 76C26 60 40 54 58 58C70 60 76 54 80 46C84 40 91 41 94 47C96 52 94 58 90 61C89 72 86 84 78 92C68 100 48 100 36 92C29 87 26 82 26 76Z"/>' +
    '<path fill="url(#g-lacquer)" d="M82 43C82 37 87 36 89 41C92 38 95 41 93 45Z"/>' +
    '<path fill="url(#g-gold)" d="M93 50L101 53L92 55Z"/>' +
    '<circle cx="88" cy="48" r="1.7" fill="#252b26" stroke="none"/>' +
    '<path d="M44 74C54 78 66 78 74 73M48 82C56 85 66 84 72 80" stroke="#7c5634" stroke-width="1" opacity=".65"/>' +
    '<circle cx="110" cy="106" r="10" fill="url(#g-gold)"/><circle cx="117" cy="96" r="6.5" fill="url(#g-gold)"/>' +
    '<path fill="url(#g-clay)" d="M123 95L128 97L123 99Z"/><circle cx="119" cy="95" r="1.2" fill="#252b26" stroke="none"/>' +
    '<circle cx="134" cy="109" r="8" fill="url(#g-gold)"/><circle cx="130" cy="100" r="5.5" fill="url(#g-gold)"/>' +
    '<path fill="url(#g-clay)" d="M125 100L120 102L125 104Z"/><circle cx="128" cy="99" r="1.1" fill="#252b26" stroke="none"/>'
  ],
  duck: ['water',
    '<path d="M18 104C52 96 104 110 142 102M30 116C64 110 98 119 130 114" stroke="#5a9893" stroke-width="1.35" opacity=".7"/>' +
    '<path fill="url(#g-ivory)" d="M30 84C36 68 58 62 82 68C94 71 102 78 104 88C104 98 88 104 66 104C44 104 28 96 30 84Z"/>' +
    '<path fill="url(#g-stone)" d="M44 78C58 70 76 72 88 82C76 92 56 94 42 86Z"/>' +
    '<path fill="url(#g-pine)" d="M88 72C94 60 96 46 102 41C109 36 118 40 119 48C119 56 112 62 105 64C102 70 102 77 102 82Z"/>' +
    '<path d="M92 66C97 67 101 66 105 63" stroke="#fffdf7" stroke-width="2.4"/>' +
    '<path fill="url(#g-gold)" d="M118 48C126 48 134 50 135 54C135 57 126 58 116 56Z"/>' +
    '<circle cx="111" cy="47" r="2" fill="#1f2521" stroke="none"/><circle cx="111.6" cy="46.3" r=".65" fill="#fff" stroke="none"/>'
  ],
  'swallow-nest': ['ochre',
    '<path fill="url(#g-wood)" d="M16 36L144 26V42L16 50Z"/>' +
    '<path fill="url(#g-clay)" d="M40 48H96C94 74 82 86 68 86C54 86 42 74 40 48Z"/>' +
    '<path d="M46 60C60 66 76 66 90 60M50 72C62 77 74 77 86 72" stroke="#6c492e" stroke-width="1.15" opacity=".7"/>' +
    '<path fill="url(#g-slate)" d="M98 78C108 66 122 64 134 72L144 64L138 78L146 86L128 84C118 90 106 88 98 78Z"/>' +
    '<path fill="url(#g-ivory)" stroke="none" d="M104 80C112 85 122 84 128 80C120 78 112 78 104 80Z"/>' +
    '<path fill="url(#g-slate)" d="M106 72C94 56 82 54 78 62C88 67 96 72 104 76Z"/>'
  ],
  cave: ['stone',
    '<path fill="url(#g-pine)" opacity=".45" stroke="none" d="M12 118C22 72 44 38 78 24C112 38 138 72 148 118Z"/>' +
    '<path fill="url(#g-stone)" d="M16 120C22 92 26 62 40 42C52 26 70 22 82 28C96 20 116 28 126 48C136 68 140 94 144 120Z"/>' +
    '<path fill="url(#g-pine)" d="M36 44C48 26 68 22 82 28C96 20 114 26 124 44C110 38 96 36 82 40C66 35 50 38 36 44Z"/>' +
    '<path fill="#2d3830" d="M62 120C62 86 68 62 80 54C92 62 98 86 98 120Z"/>' +
    '<ellipse cx="80" cy="82" rx="11" ry="17" fill="url(#g-gold)" fill-opacity=".86" stroke="none"/>' +
    '<path fill="url(#g-gold)" fill-opacity=".34" stroke="none" d="M66 120L76 86H84L94 120Z"/>' +
    '<path d="M34 72C42 78 48 92 46 112M126 70C118 78 112 92 114 112M54 46C60 52 62 60 60 70M106 46C100 52 98 60 100 70" stroke="#535d51" stroke-width="1.2" opacity=".7"/>' +
    '<path fill="url(#g-petal)" d="M44 96C48 92 54 94 51 99C48 101 44 99 44 96ZM108 102C112 98 118 100 115 105C112 107 108 105 108 102Z"/>'
  ],
  pond: ['water',
    '<ellipse cx="80" cy="86" rx="60" ry="32" fill="url(#g-water)"/>' +
    '<ellipse cx="80" cy="86" rx="50" ry="24" fill="none" stroke="#53938f" stroke-width="1" opacity=".55"/>' +
    '<path fill="url(#g-leaf)" d="M40 82C40 72 56 68 68 74L60 80L70 82C68 92 50 94 40 82ZM96 92C96 84 110 80 120 86L114 91L122 93C118 100 102 102 96 92Z"/>' +
    '<path fill="url(#g-petal)" d="M56 72C52 64 56 56 61 60C66 56 70 64 66 72Z"/>' +
    '<path d="M30 52C58 44 102 44 130 52M64 102C76 98 88 104 102 100" stroke="#4e7c68" stroke-width="1.2" opacity=".7"/>'
  ],
  shrub: ['green',
    SHADOW +
    '<path fill="url(#g-pine)" d="M24 106C16 86 28 66 48 64C54 44 74 36 92 44C110 38 130 52 132 72C144 82 140 104 124 110C106 118 46 118 24 106Z"/>' +
    '<path fill="url(#g-leaf)" d="M32 106C28 88 40 74 56 74C64 56 84 54 96 66C112 64 126 78 122 96C116 112 46 116 32 106Z"/>' +
    '<path fill="url(#g-leaf)" d="M52 110C52 94 64 84 80 86C94 84 106 94 106 110C92 116 66 116 52 110Z"/>' +
    '<path d="M58 112C54 94 48 82 42 74M80 114V78M100 112C104 96 110 84 116 76" stroke="#3c5e3f" stroke-width="1.25" opacity=".72"/>' +
    '<circle cx="48" cy="84" r="2.6" fill="url(#g-lacquer)" stroke="none"/><circle cx="88" cy="70" r="2.5" fill="url(#g-lacquer)" stroke="none"/><circle cx="110" cy="88" r="2.6" fill="url(#g-lacquer)" stroke="none"/>'
  ],
  duckweed: ['water',
    '<ellipse cx="80" cy="78" rx="58" ry="34" fill="url(#g-water)" fill-opacity=".62"/>' +
    '<g fill="url(#g-leaf)">' +
    '<circle cx="52" cy="68" r="8"/><circle cx="64" cy="62" r="6"/><circle cx="66" cy="76" r="7.5"/>' +
    '<circle cx="84" cy="68" r="8.5"/><circle cx="98" cy="64" r="6.5"/><circle cx="94" cy="80" r="7"/>' +
    '<circle cx="72" cy="90" r="6.5"/><circle cx="110" cy="76" r="6"/><circle cx="48" cy="84" r="5.5"/>' +
    '</g>' +
    '<path d="M36 96C64 90 96 100 126 92" stroke="#52918e" stroke-width="1.15" opacity=".6"/>'
  ],
  'pond-watergrass': ['water',
    '<ellipse cx="80" cy="116" rx="56" ry="12" fill="url(#g-water)" fill-opacity=".55" stroke="none"/>' +
    '<path fill="url(#g-leaf)" d="M52 116C44 96 58 76 46 54C38 40 44 26 52 22C50 40 62 56 58 78C56 94 58 106 58 116Z"/>' +
    '<path fill="url(#g-pine)" d="M76 116C70 92 86 70 76 46C70 32 76 20 84 18C82 36 94 54 88 78C84 94 84 106 84 116Z"/>' +
    '<path fill="url(#g-leaf)" d="M102 116C98 96 112 78 104 58C98 44 106 32 114 30C110 46 120 62 114 82C110 96 108 108 108 116Z"/>' +
    '<path fill="url(#g-stone)" d="M40 116C46 108 60 108 66 116ZM92 116C98 109 112 109 118 116Z"/>' +
    '<circle cx="66" cy="48" r="2.8" fill="#eefaf7" stroke="#5b9792" stroke-width="1"/><circle cx="96" cy="36" r="2.2" fill="#eefaf7" stroke="#5b9792" stroke-width="1"/><circle cx="70" cy="30" r="1.8" fill="#eefaf7" stroke="#5b9792" stroke-width="1"/>'
  ],
  calamus: ['green',
    '<path fill="url(#g-bamboo)" d="M16 32L58 46L54 55L16 42Z"/>' +
    '<path d="M56 52C58 64 58 74 56 86" stroke="#5b9792" stroke-width="1.5" stroke-dasharray="4 4"/>' +
    '<path fill="url(#g-stone)" d="M26 118C38 100 58 98 76 110C96 98 118 102 132 118Z"/>' +
    '<path fill="url(#g-leaf)" d="M72 112C64 78 60 50 56 32C68 48 74 78 78 112ZM78 112C78 74 82 40 88 18C91 40 90 74 85 112ZM85 112C95 78 106 50 118 32C108 54 98 82 90 112ZM90 112C104 90 118 74 132 66C118 80 104 96 94 112Z"/>' +
    '<path fill="url(#g-gold)" d="M98 62C104 50 110 46 113 48C113 54 107 62 100 66Z"/>'
  ],
  trellis: ['green',
    SHADOW +
    '<path d="M30 118V42M130 118V42M20 46H140M26 62H134M56 42V116M104 42V116" stroke="#785838" stroke-width="2.1"/>' +
    '<path fill="url(#g-leaf)" d="M34 48C46 32 68 32 76 46C66 56 44 56 34 48ZM80 44C94 30 118 32 128 48C116 58 92 56 80 44Z"/>' +
    '<path fill="url(#g-bamboo)" d="M62 64C54 72 56 92 64 94C72 92 74 72 66 64ZM106 60C98 68 100 88 108 90C116 88 118 68 110 60Z"/>'
  ],
  garden: ['green',
    SHADOW +
    '<path fill="url(#g-wood)" d="M20 96L42 66H118L140 96L122 118H38Z"/>' +
    '<path d="M30 96H130M36 82H124" stroke="#6d5034" stroke-width="1.3"/>' +
    '<g fill="url(#g-leaf)">' +
    '<circle cx="52" cy="76" r="9"/><circle cx="78" cy="74" r="9"/><circle cx="104" cy="76" r="9"/>' +
    '<circle cx="48" cy="96" r="10"/><circle cx="80" cy="96" r="10"/><circle cx="112" cy="96" r="10"/>' +
    '</g>'
  ],
  mulberry: ['green',
    SHADOW +
    '<path d="M22 114C52 94 82 68 124 38M62 86C52 72 46 58 44 44M86 66C98 66 112 72 124 80" stroke="#6c4d32" stroke-width="2.4"/>' +
    '<path fill="url(#g-leaf)" d="M46 48C28 48 20 32 30 22C42 20 56 30 52 46ZM72 56C66 36 82 22 96 28C104 38 92 54 76 58ZM112 74C126 66 142 74 138 88C126 94 112 86 112 74ZM52 88C34 92 22 80 28 68C40 64 54 74 56 86Z"/>' +
    '<g fill="#643353" stroke="#3c2033" stroke-width="1">' +
    '<ellipse cx="70" cy="84" rx="5.5" ry="10" transform="rotate(14 70 84)"/>' +
    '<ellipse cx="96" cy="64" rx="5" ry="9.5" transform="rotate(-14 96 64)"/>' +
    '<ellipse cx="108" cy="84" rx="4.5" ry="8" transform="rotate(20 108 84)" fill="#a04b68"/>' +
    '</g>'
  ],
  woodpile: ['ochre',
    SHADOW +
    '<g fill="url(#g-wood)">' +
    '<rect x="26" y="88" width="108" height="24" rx="10"/><rect x="34" y="66" width="92" height="24" rx="10"/><rect x="46" y="44" width="68" height="24" rx="10"/>' +
    '</g>' +
    '<g fill="url(#g-thatch)">' +
    '<circle cx="38" cy="100" r="10"/><circle cx="66" cy="100" r="10"/><circle cx="94" cy="100" r="10"/><circle cx="122" cy="100" r="10"/>' +
    '<circle cx="52" cy="78" r="10"/><circle cx="80" cy="78" r="10"/><circle cx="108" cy="78" r="10"/>' +
    '<circle cx="66" cy="56" r="10"/><circle cx="94" cy="56" r="10"/>' +
    '</g>'
  ],
  'lotus-rhizome': ['ochre',
    SHADOW +
    '<path fill="url(#g-fur-l)" d="M18 82C22 68 38 64 52 70C58 72 62 70 68 65C82 56 102 60 110 74C116 74 122 72 126 74V96C120 98 114 96 108 94C98 106 78 106 66 95C52 102 24 98 18 82Z"/>' +
    '<path d="M58 71V96M108 74V95M54 98L50 112M61 98L64 112M106 96L104 110M111 96L116 109" stroke="#856f52" stroke-width="1.35"/>' +
    '<ellipse cx="126" cy="85" rx="11" ry="13" fill="url(#g-ivory)"/>' +
    '<g fill="#7d6447" stroke="none">' +
    '<circle cx="126" cy="85" r="1.7"/>' +
    '<circle cx="126" cy="77.5" r="1.8"/><circle cx="132" cy="81" r="1.7"/><circle cx="132" cy="89" r="1.7"/>' +
    '<circle cx="126" cy="92.5" r="1.8"/><circle cx="120" cy="89" r="1.7"/><circle cx="120" cy="81" r="1.7"/>' +
    '</g>'
  ],
  vat: ['water',
    SHADOW +
    '<path fill="url(#g-clay)" d="M30 48C46 38 114 38 130 48C136 80 128 112 106 118C88 123 72 123 54 118C32 112 24 80 30 48Z"/>' +
    '<ellipse cx="80" cy="48" rx="50" ry="13" fill="url(#g-wood)"/>' +
    '<ellipse cx="80" cy="50" rx="41" ry="9" fill="url(#g-water)"/>' +
    '<ellipse cx="80" cy="50" rx="22" ry="4.5" fill="none" stroke="#eefaf7" stroke-width="1.1"/>' +
    '<path d="M36 82C64 92 96 92 124 82" stroke="#6c452b" stroke-width="1.3" opacity=".65"/>'
  ],
  'water-mortar': ['ochre',
    SHADOW +
    '<path fill="url(#g-stone)" d="M96 86H136L130 116H102Z"/>' +
    '<ellipse cx="116" cy="86" rx="20" ry="6" fill="url(#g-ivory)"/>' +
    '<path d="M74 62V116M60 116H88" stroke="#6c4c31" stroke-width="2.6"/>' +
    '<path fill="url(#g-wood)" d="M24 58L122 68V76L24 68Z"/>' +
    '<path fill="url(#g-wood)" d="M112 68H120V92H112Z"/>' +
    '<path fill="url(#g-water)" d="M20 52H42V66H24Z"/>'
  ],
  'fish-trap': ['water',
    '<path fill="url(#g-stone)" d="M20 114C24 98 38 94 50 104C58 98 70 100 76 114ZM96 114C104 98 120 96 138 114Z"/>' +
    '<path fill="url(#g-thatch)" d="M26 76C42 54 78 48 124 58V94C78 104 42 98 26 76Z"/>' +
    '<ellipse cx="124" cy="76" rx="11" ry="18" fill="url(#g-wood)"/>' +
    '<ellipse cx="124" cy="76" rx="6.5" ry="11" fill="#4f3924" stroke="none"/>' +
    '<path d="M44 62V90M64 56V96M84 54V98M104 56V96M32 76H113M38 66L114 66M38 86L114 86" stroke="#755936" stroke-width="1.15" opacity=".76"/>' +
    '<path d="M16 118C52 110 104 124 144 114" stroke="#5b9792" stroke-width="1.4"/>'
  ],
  'harvest-tub': ['water',
    '<path d="M18 112C54 104 106 118 142 110" stroke="#5b9792" stroke-width="1.35"/>' +
    '<path fill="url(#g-wood)" d="M26 70H134L124 106C98 118 62 118 36 106Z"/>' +
    '<ellipse cx="80" cy="70" rx="54" ry="14" fill="url(#g-thatch)"/>' +
    '<path fill="url(#g-leaf)" d="M52 68C60 54 78 52 88 66C76 74 60 74 52 68Z"/>' +
    '<path fill="url(#g-petal)" d="M88 68C86 54 96 46 104 54C110 62 102 72 88 68Z"/>' +
    '<path d="M32 88C64 98 96 98 128 88" stroke="#5c4128" stroke-width="1.4"/>'
  ],
  'thatched-pavilion': ['ochre',
    SHADOW +
    '<path d="M36 62V116M124 62V116M26 116H134" stroke="#745334" stroke-width="2.5"/>' +
    '<path fill="url(#g-thatch)" d="M16 66L80 22L144 66C112 58 48 58 16 66Z"/>' +
    '<path d="M44 48H116M60 36H100" stroke="#82663c" stroke-width="1.2" opacity=".7"/>' +
    '<path fill="url(#g-stone)" d="M62 94H98V101H62ZM74 101H86V116H74Z"/>' +
    '<rect x="44" y="104" width="12" height="12" rx="2" fill="url(#g-stone)"/>' +
    '<rect x="104" y="104" width="12" height="12" rx="2" fill="url(#g-stone)"/>'
  ],
  coop: ['ochre',
    SHADOW +
    '<path fill="url(#g-wood)" d="M34 72H126V116H34Z"/>' +
    '<path fill="url(#g-thatch)" d="M20 76L80 34L140 76C112 70 48 70 20 76Z"/>' +
    '<path fill="#3c3024" d="M68 116V90C74 82 86 82 92 90V116Z"/>' +
    '<path d="M46 76V116M58 76V116M102 76V116M114 76V116" stroke="#5a3f28" stroke-width="1.25"/>'
  ],
  bench: ['ochre',
    SHADOW +
    '<path fill="url(#g-wood)" d="M22 68L36 58H126L138 68V78H22Z"/>' +
    '<path fill="url(#g-wood)" d="M36 78H46V114H36ZM114 78H124V114H114Z"/>' +
    '<path d="M46 96H114M22 68H138" stroke="#5a3f28" stroke-width="1.8"/>'
  ],
  scarecrow: ['ochre',
    SHADOW +
    '<path d="M80 30V120M34 62H126" stroke="#795736" stroke-width="2.8"/>' +
    '<path fill="url(#g-thatch)" d="M52 44L80 24L108 44Z"/>' +
    '<circle cx="80" cy="50" r="10" fill="url(#g-fur-l)"/>' +
    '<path fill="url(#g-indigo)" d="M56 60H104L112 96H48Z"/>' +
    '<path d="M58 96L54 110M72 96L70 112M88 96L90 112M102 96L106 110" stroke="#b6985e" stroke-width="1.6"/>'
  ],
  clothesline: ['indigo',
    SHADOW +
    '<path d="M24 120V30M136 120V30" stroke="#6c5032" stroke-width="2.4"/>' +
    '<path d="M24 38C60 50 100 50 136 38" stroke="#7c7358" stroke-width="1.4"/>' +
    '<path fill="url(#g-indigo)" d="M40 44L56 46L72 48L68 94H42Z"/>' +
    '<path fill="url(#g-ivory)" d="M86 48L104 46L120 44L116 92H88Z"/>'
  ],
  'drying-mat': ['ochre',
    SHADOW +
    '<ellipse cx="80" cy="84" rx="58" ry="26" fill="url(#g-thatch)"/>' +
    '<ellipse cx="80" cy="84" rx="46" ry="19" fill="none" stroke="#997f4c" stroke-width="1.2"/>' +
    '<g fill="url(#g-gold)" stroke="none">' +
    '<circle cx="62" cy="80" r="4"/><circle cx="74" cy="76" r="4.5"/><circle cx="88" cy="80" r="4"/><circle cx="98" cy="86" r="4"/><circle cx="70" cy="90" r="4.5"/><circle cx="84" cy="92" r="4"/>' +
    '</g>'
  ],
  'indigo-vat': ['indigo',
    SHADOW +
    '<path d="M28 118V32M132 118V32M22 38H138" stroke="#6c4d32" stroke-width="2.2"/>' +
    '<path fill="url(#g-indigo)" d="M44 38H84V96C70 100 56 96 44 98Z"/>' +
    '<path fill="url(#g-clay)" d="M86 74C98 66 118 66 130 74L126 116C114 122 102 122 90 116Z"/>' +
    '<ellipse cx="108" cy="74" rx="22" ry="7" fill="url(#g-indigo)"/>'
  ],
  'shrine-stone': ['stone',
    SHADOW +
    '<path fill="url(#g-stone)" d="M52 118L60 44C68 30 92 30 100 44L108 118Z"/>' +
    '<path d="M46 66C68 74 92 74 114 66" stroke="#b95645" stroke-width="2.4"/>' +
    '<path fill="url(#g-lacquer)" d="M104 68L116 90L108 92L98 70Z"/>' +
    '<path fill="url(#g-gold)" d="M92 71L98 94L90 95L86 72Z"/>' +
    '<path fill="url(#g-leaf)" d="M54 50C62 36 80 34 94 42C82 48 66 50 54 50Z" opacity=".65"/>'
  ],
  'plum-tree': ['green',
    '<path d="M20 116C54 96 90 68 134 36M62 88C52 72 46 56 42 42M84 72C102 74 118 82 132 90" stroke="#75523b" stroke-width="2.5"/>' +
    '<path fill="url(#g-leaf)" d="M44 46C26 42 18 28 28 20C40 22 50 32 48 45ZM96 50C98 34 112 24 124 28C124 40 110 50 96 50ZM106 78C122 72 138 78 136 90C122 94 108 88 106 78ZM48 96C34 98 22 88 26 78C38 76 50 84 48 96Z"/>' +
    '<circle cx="70" cy="76" r="12" fill="url(#g-gold)"/><circle cx="94" cy="58" r="11" fill="url(#g-petal)"/><circle cx="88" cy="84" r="9.5" fill="url(#g-gold)"/>' +
    '<circle cx="66" cy="71" r="2.6" fill="#fffdf7" stroke="none" opacity=".68"/><circle cx="90" cy="53" r="2.3" fill="#fffdf7" stroke="none" opacity=".68"/>'
  ],
  'chestnut-tree': ['ochre',
    '<path d="M22 114C56 94 92 68 136 36M68 82C56 68 48 56 42 44" stroke="#75523b" stroke-width="2.5"/>' +
    '<path fill="url(#g-leaf)" d="M44 48C26 42 20 26 32 20C46 24 54 36 52 48ZM94 56C106 38 124 34 134 42C126 54 108 60 94 56ZM96 78C114 74 132 82 130 94C116 98 100 88 96 78Z"/>' +
    '<circle cx="72" cy="72" r="17" fill="url(#g-leaf)"/>' +
    '<path fill="url(#g-clay)" d="M62 66C70 60 80 64 82 76C74 82 62 78 62 66ZM76 64C84 62 90 68 86 78C80 80 74 74 76 64Z"/>' +
    '<path d="M55 72H46M89 72H98M72 55V46M72 89V98M60 60L53 53M84 84L91 91M60 84L53 91M84 60L91 53" stroke="#486944" stroke-width="1.35"/>'
  ],
  field: ['green',
    '<path fill="url(#g-leaf)" d="M18 114L44 54H116L142 114Z"/>' +
    '<path d="M36 114L56 54M58 114L70 54M80 114V54M102 114L90 54M124 114L104 54" stroke="#5c7b48" stroke-width="1.6"/>' +
    '<path d="M18 54C52 38 108 38 142 54" stroke="#7e9b89" stroke-width="1.3" opacity=".65"/>'
  ],
  thresh: ['gold',
    '<ellipse cx="80" cy="96" rx="60" ry="24" fill="url(#g-thatch)"/>' +
    '<ellipse cx="80" cy="96" rx="44" ry="16" fill="url(#g-gold)" fill-opacity=".65" stroke="none"/>' +
    '<path fill="url(#g-stone)" d="M56 62H104C110 62 110 82 104 82H56C50 82 50 62 56 62Z"/>' +
    '<ellipse cx="56" cy="72" rx="6" ry="10" fill="url(#g-ivory)"/>' +
    '<path d="M46 72H56M108 72H122" stroke="#6c4d32" stroke-width="2.2"/>'
  ],

  // === 扩展词条专图（一物一画） ===
  'plowing-ox': ['ochre',
    '<path d="M14 116C52 112 108 118 146 114M20 123C58 119 102 125 140 121" stroke="#7c5c38" stroke-width="1.4" opacity=".72"/>' +
    '<path d="M22 100C44 100 62 84 74 68M36 100L28 66" stroke="#6b4a2e" stroke-width="2.4"/>' +
    '<path fill="url(#g-slate)" d="M38 98L30 114H56L48 96Z"/>' +
    '<path fill="#8e623b" d="M84 86L81 114H86L90 88Z"/>' +
    '<path fill="#8e623b" d="M110 86L112 114H117L116 86Z"/>' +
    '<path fill="url(#g-fur)" d="M70 72C70 58 80 54 96 55C106 55 113 50 120 53L129 61L136 72C137 76 134 80 128 81L120 79L116 114H111L109 88C98 90 86 90 78 86L72 114H67L70 84Z"/>' +
    '<path d="M118 53C115 44 110 40 105 42M124 53C130 45 137 44 141 48M74 66L114 60" stroke="#5f4934" stroke-width="2"/>' +
    '<circle cx="126" cy="66" r="1.6" fill="#232824" stroke="none"/>'
  ],
  'bamboo-conduit': ['water',
    '<path d="M40 72L28 118M40 72L52 118M90 86L78 122M90 86L102 122" stroke="#755234" stroke-width="2.2"/>' +
    '<path fill="url(#g-bamboo)" d="M18 46L112 74L108 86L14 58Z"/>' +
    '<path fill="url(#g-water)" stroke="none" opacity=".82" d="M22 49L109 75L108 79L20 53Z"/>' +
    '<path d="M110 80C120 84 124 94 124 106" stroke="#529492" stroke-width="2.2"/>' +
    '<path fill="url(#g-clay)" d="M106 102C116 97 132 97 140 102L136 122C128 126 118 126 110 122Z"/>' +
    '<ellipse cx="123" cy="102" rx="17" ry="4.5" fill="url(#g-water)"/>'
  ],
  'camphor-hollow-brew': ['blossom',
    SHADOW +
    '<path fill="url(#g-wood)" d="M24 118C34 94 38 72 40 46H120C122 72 126 94 136 118C122 114 110 112 98 118H62C50 112 38 114 24 118Z"/>' +
    '<path fill="url(#g-leaf)" d="M22 50C12 38 22 22 42 22C54 12 74 10 88 18C104 12 126 18 134 32C146 42 138 56 122 54C106 58 54 58 22 50Z"/>' +
    '<path fill="#38291d" d="M54 118C52 86 62 64 80 62C98 64 108 86 106 118Z"/>' +
    '<path fill="url(#g-clay)" d="M64 80C74 74 86 74 96 80C101 94 99 108 92 116H68C61 108 59 94 64 80Z"/>' +
    '<path fill="url(#g-lacquer)" d="M68 76C75 72 85 72 92 76L89 84H71Z"/>' +
    '<path d="M44 68C44 82 40 94 34 106M116 68C116 82 120 94 126 106" stroke="#5d3f26" stroke-width="1.2" opacity=".65"/>' +
    '<path fill="url(#g-petal)" d="M36 42C41 36 48 39 45 45C41 47 36 45 36 42ZM112 38C117 32 124 35 121 41C117 43 112 41 112 38ZM48 92C53 88 58 91 55 96C52 98 48 96 48 92Z"/>'
  ],
  'ancient-climbing-kiln': ['ochre',
    SHADOW +
    '<path d="M84 36C80 26 88 20 84 12M94 38C98 28 92 22 96 15" stroke="#8b948c" stroke-width="1.5" opacity=".75"/>' +
    '<path fill="url(#g-clay)" d="M22 116C26 66 50 40 84 40C118 40 138 66 142 116Z"/>' +
    '<path fill="url(#g-stone)" d="M74 34H94V44H74Z"/>' +
    '<path fill="#3a281d" d="M66 116V84C72 72 96 72 102 84V116Z"/>' +
    '<path fill="url(#g-fire)" d="M74 116C75 98 81 90 84 96C87 88 93 98 94 116Z"/>' +
    '<path fill="url(#g-clay)" d="M24 94C30 90 36 90 42 94L40 116H26ZM118 96C124 92 130 92 136 96L134 116H120Z"/>'
  ],
  'lanke-chess-crag': ['stone',
    SHADOW +
    '<path fill="url(#g-stone)" d="M18 94C24 62 46 48 84 46C116 46 138 64 142 94L126 116H34Z"/>' +
    '<path fill="url(#g-ivory)" d="M36 74L72 56L120 72L84 92Z"/>' +
    '<path d="M48 68L96 86M60 62L108 79M54 81L90 62M68 86L104 67" stroke="#535c50" stroke-width="1"/>' +
    '<circle cx="72" cy="70" r="3" fill="#252c27" stroke="none"/><circle cx="88" cy="76" r="3" fill="#fffdf7" stroke-width="1"/><circle cx="78" cy="80" r="2.8" fill="#252c27" stroke="none"/><circle cx="64" cy="76" r="2.8" fill="#fffdf7" stroke-width="1"/>' +
    '<path fill="url(#g-gold)" d="M118 82C114 74 126 70 128 78C136 86 136 102 126 104C116 104 112 92 118 82Z"/>' +
    '<path d="M115 84H131" stroke="#b04a3a" stroke-width="1.6"/>'
  ],
  'split-log-bridge': ['water',
    '<path d="M16 114C52 104 102 122 144 110M28 124C64 118 98 126 132 121" stroke="#5b9792" stroke-width="1.35"/>' +
    '<path fill="url(#g-leaf)" d="M14 104C22 90 36 88 46 98L34 108ZM114 82C126 72 138 74 146 86L130 92Z"/>' +
    '<path fill="url(#g-wood)" d="M18 94L124 58L138 66L32 106Z"/>' +
    '<path fill="#7c5634" d="M18 94L32 106V113L18 101Z"/>' +
    '<path d="M36 92V68M78 76V52M120 60V38M28 72L126 36" stroke="#6f7d46" stroke-width="2.1"/>'
  ],
  'deer-brushwood-hermitage': ['green',
    '<path fill="url(#g-pine)" opacity=".45" stroke="none" d="M16 106C44 76 72 72 96 86C116 74 134 78 146 106Z"/>' +
    '<path fill="url(#g-bamboo)" d="M24 118L28 24H34L30 118ZM126 118L130 30H136L132 118Z"/>' +
    '<path fill="url(#g-leaf)" d="M32 42C44 32 56 34 62 42C52 46 42 46 32 42ZM128 48C116 38 104 40 98 48C108 52 118 52 128 48Z"/>' +
    '<path fill="url(#g-wood)" d="M34 94H126V104H34Z"/>' +
    '<path d="M44 72V118M64 72V104M84 72V104M104 72V104M116 72V118M34 74H126M34 86H126" stroke="#755233" stroke-width="2"/>'
  ],
  'mountain-tea-shelter': ['green',
    SHADOW +
    '<path d="M34 56V116M126 56V116M24 116H136" stroke="#6f4d31" stroke-width="2.4"/>' +
    '<path fill="url(#g-thatch)" d="M16 60L80 20L144 60C114 52 46 52 16 60Z"/>' +
    '<ellipse cx="62" cy="98" rx="24" ry="10" fill="url(#g-bamboo)"/>' +
    '<ellipse cx="62" cy="98" rx="18" ry="6.5" fill="url(#g-leaf)" stroke="none"/>' +
    '<path fill="url(#g-clay)" d="M96 92H118L114 114H100Z"/>' +
    '<path fill="url(#g-slate)" d="M99 82C105 76 111 76 116 82L114 92H101Z"/>' +
    '<path d="M104 74C100 66 106 60 104 54M112 74C116 66 110 60 112 54" stroke="#85928b" stroke-width="1.25"/>'
  ],
  'wuling-ferry-pavilion': ['water',
    '<path d="M14 118C52 110 104 124 146 114" stroke="#5b9792" stroke-width="1.4"/>' +
    '<path d="M34 58V114M104 58V114M24 114H114" stroke="#6c4b30" stroke-width="2.3"/>' +
    '<path fill="url(#g-thatch)" d="M18 62L69 24L120 62C94 55 44 55 18 62Z"/>' +
    '<path d="M90 58V72" stroke="#6c4b30" stroke-width="1.4"/>' +
    '<rect x="83" y="72" width="14" height="18" rx="5" fill="url(#g-gold)"/>' +
    '<path d="M120 114L138 56M116 74L142 74" stroke="#755234" stroke-width="1.8"/>' +
    '<path fill="url(#g-ivory)" fill-opacity=".68" d="M116 74L142 74L136 104L118 98Z"/>' +
    '<path d="M122 74L126 100M132 74L130 102M117 86H139" stroke="#6a7268" stroke-width=".95"/>'
  ],
  'cloud-ridge-woodcutter-hut': ['ochre',
    SHADOW +
    '<path d="M98 30C94 22 102 16 98 10M106 32C110 24 104 18 108 12" stroke="#8c968e" stroke-width="1.4" opacity=".75"/>' +
    '<path fill="url(#g-clay)" d="M30 68H116V116H30Z"/>' +
    '<path fill="url(#g-thatch)" d="M16 72L73 28L130 72C102 65 44 65 16 72Z"/>' +
    '<path fill="url(#g-wood)" d="M46 84H70V116H46Z"/>' +
    '<g fill="url(#g-thatch)">' +
    '<circle cx="88" cy="110" r="6"/><circle cx="100" cy="110" r="6"/><circle cx="94" cy="100" r="6"/>' +
    '</g>' +
    '<path d="M118 114L140 58M124 72L134 76" stroke="#6b4b30" stroke-width="2.1"/>'
  ],
  'outskirt-welcoming-pine': ['green',
    SHADOW +
    '<path fill="url(#g-wood)" d="M52 122C56 102 62 84 54 62C50 51 60 39 74 32L79 37C67 44 61 52 64 62C69 78 67 100 64 122Z"/>' +
    '<path d="M62 72C82 68 102 66 122 68M58 54C46 53 36 54 28 56" stroke="#6b4b32" stroke-width="2.4"/>' +
    '<path fill="url(#g-pine)" d="M46 37C58 22 82 18 104 26C112 29 114 36 106 39C88 42 64 42 46 37Z"/>' +
    '<path fill="url(#g-ivory)" stroke="none" opacity=".9" d="M52 31C64 21 84 20 100 26C90 29 70 30 52 31Z"/>' +
    '<path fill="url(#g-pine)" d="M18 59C29 45 50 42 70 49C77 52 77 59 69 61C52 63 32 63 18 59Z"/>' +
    '<path fill="url(#g-ivory)" stroke="none" opacity=".9" d="M24 53C34 44 52 43 66 49C56 52 38 53 24 53Z"/>' +
    '<path fill="url(#g-pine)" d="M78 70C92 56 116 54 136 62C143 65 142 72 133 74C114 76 94 75 78 70Z"/>' +
    '<path fill="url(#g-ivory)" stroke="none" opacity=".9" d="M84 64C98 55 118 55 132 62C120 65 100 65 84 64Z"/>'
  ],
  'bamboo-slips-desk': ['ochre',
    SHADOW +
    '<path fill="url(#g-wood)" d="M18 82H142V92H18ZM30 92H40V118H30ZM120 92H130V118H120Z"/>' +
    '<rect x="28" y="46" width="66" height="36" rx="3" fill="url(#g-thatch)"/>' +
    '<path d="M39 46V82M50 46V82M61 46V82M72 46V82M83 46V82M24 54H98M24 74H98" stroke="#7c633b" stroke-width="1.15"/>' +
    '<rect x="104" y="64" width="26" height="18" rx="3" fill="url(#g-slate)"/>' +
    '<ellipse cx="117" cy="72" rx="8" ry="4.5" fill="#232925" stroke="none"/>' +
    '<path d="M100 54L134 50" stroke="#6c4d32" stroke-width="2.1"/>' +
    '<path fill="url(#g-ivory)" d="M134 48L142 50L134 53Z"/>'
  ],
  'lacquer-ear-cup': ['ochre',
    SHADOW +
    '<path fill="url(#g-wood)" d="M22 96H138V104H22ZM36 104H44V116H36ZM116 104H124V116H116Z"/>' +
    '<path fill="url(#g-slate)" d="M44 68C44 88 60 96 80 96C100 96 116 88 116 68Z"/>' +
    '<path fill="url(#g-slate)" d="M44 62C28 54 24 68 34 78C39 82 46 80 50 76Z"/>' +
    '<path fill="url(#g-slate)" d="M116 62C132 54 136 68 126 78C121 82 114 80 110 76Z"/>' +
    '<ellipse cx="80" cy="66" rx="36" ry="15" fill="url(#g-slate)"/>' +
    '<ellipse cx="80" cy="66" rx="29" ry="10.5" fill="url(#g-lacquer)"/>' +
    '<path d="M32 64C36 60 42 62 46 66M128 64C124 60 118 62 114 66" stroke="#e4b870" stroke-width="1.2" opacity=".82"/>'
  ],
  'spring-oriole': ['blossom',
    '<path d="M20 112C54 102 98 92 142 82" stroke="#7d5838" stroke-width="2.2"/>' +
    '<circle cx="126" cy="80" r="6" fill="url(#g-petal)"/><circle cx="38" cy="102" r="5" fill="url(#g-petal)"/>' +
    '<path fill="url(#g-slate)" d="M52 80L22 92L26 98L59 88Z"/>' +
    '<path fill="url(#g-gold)" d="M52 78C55 60 72 47 93 48C105 49 112 56 110 66C108 81 92 92 73 90C62 89 52 84 52 78Z"/>' +
    '<path fill="url(#g-slate)" d="M58 75C68 65 84 62 96 67C91 77 75 82 58 75Z"/>' +
    '<path d="M94 55C99 54 105 55 109 57" stroke="#2f3531" stroke-width="2.2"/>' +
    '<path fill="url(#g-clay)" d="M109 54L122 57L109 61Z"/>' +
    '<circle cx="101" cy="54" r="2.2" fill="#252c27" stroke="none"/>' +
    '<path d="M77 90L75 102M86 88L88 100" stroke="#5b4432" stroke-width="1.35"/>'
  ],
  'spring-mandarin-duck': ['water',
    '<path d="M18 112C52 106 96 116 142 108M34 122C66 118 102 124 130 119" stroke="#6aa5a0" stroke-width="1.2" opacity=".6"/>' +
    '<path fill="url(#g-fur)" d="M36 96C34 80 48 70 72 70C92 70 108 78 114 90C110 100 94 106 72 106C50 106 38 102 36 96Z"/>' +
    '<path fill="url(#g-gold)" d="M56 76L66 44L82 56L76 84Z"/>' +
    '<path fill="url(#g-lacquer)" d="M90 74C98 76 108 82 114 90C106 95 96 96 88 92Z"/>' +
    '<path fill="url(#g-pine)" d="M94 74C94 56 102 44 114 44C122 44 126 50 124 58C121 66 114 74 106 78Z"/>' +
    '<path fill="url(#g-ivory)" stroke="none" d="M105 49C112 48 118 50 122 53C118 56 111 55 105 53Z"/>' +
    '<path fill="url(#g-lacquer)" d="M122 54L135 58L122 61Z"/>' +
    '<circle cx="115" cy="52" r="2.1" fill="#252b27" stroke="none"/>'
  ],
  'spring-butterfly': ['blossom',
    '<path fill="url(#g-petal)" d="M77 68C58 40 30 30 22 46C16 58 34 74 58 76C67 77 73 75 77 72Z"/>' +
    '<path fill="url(#g-petal)" d="M83 68C102 40 130 30 138 46C144 58 126 74 102 76C93 77 87 75 83 72Z"/>' +
    '<path fill="url(#g-ivory)" d="M77 75C58 76 38 86 42 100C46 112 64 108 75 90Z"/>' +
    '<path fill="url(#g-ivory)" d="M83 75C102 76 122 86 118 100C114 112 96 108 85 90Z"/>' +
    '<circle cx="46" cy="56" r="5" fill="url(#g-gold)" stroke="none" opacity=".82"/>' +
    '<circle cx="114" cy="56" r="5" fill="url(#g-gold)" stroke="none" opacity=".82"/>' +
    '<path fill="url(#g-slate)" d="M77 56C77 52 83 52 83 56L82 96C82 99 78 99 78 96Z"/>' +
    '<path d="M78 54C74 44 68 38 64 38M82 54C86 44 92 38 96 38" stroke-width="1.2"/>'
  ],
  'summer-kingfisher': ['water',
    '<path d="M22 114C56 106 100 98 136 92" stroke="#6c5238" stroke-width="2.1"/>' +
    '<path fill="url(#g-water)" d="M54 84L34 94L38 99L60 90Z"/>' +
    '<path fill="url(#g-clay)" d="M58 86C62 72 78 64 96 68C104 70 106 82 98 90C86 96 68 95 58 86Z"/>' +
    '<path fill="url(#g-indigo)" d="M54 83C58 62 76 46 98 48C107 49 112 56 108 65C97 65 86 70 76 76C68 81 60 84 54 83Z"/>' +
    '<path fill="url(#g-water)" d="M62 79C72 68 86 64 96 68C90 77 76 82 62 79Z"/>' +
    '<path fill="url(#g-slate)" d="M108 54L138 60L107 62Z"/>' +
    '<circle cx="100" cy="54" r="2.2" fill="#232a26" stroke="none"/>' +
    '<path d="M78 92L76 104M86 91L88 102" stroke="#a65239" stroke-width="1.45"/>'
  ],
  'summer-frog': ['green',
    '<ellipse cx="80" cy="112" rx="50" ry="15" fill="url(#g-leaf)"/>' +
    '<path d="M80 112L126 107" stroke="#48724e" stroke-width="1.1" opacity=".7"/>' +
    '<path fill="url(#g-leaf)" d="M46 96C44 74 62 58 86 58C106 58 118 70 116 86C114 98 98 106 76 106C58 106 47 102 46 96Z"/>' +
    '<path fill="url(#g-ivory)" stroke="none" opacity=".82" d="M64 98C78 104 98 102 110 92C102 91 84 91 64 98Z"/>' +
    '<path fill="url(#g-pine)" d="M44 96C34 88 38 74 52 76C58 77 62 88 54 102L38 106Z"/>' +
    '<circle cx="94" cy="59" r="6.5" fill="url(#g-gold)"/>' +
    '<circle cx="107" cy="61" r="6.5" fill="url(#g-gold)"/>' +
    '<circle cx="95" cy="58.5" r="2.6" fill="#252c27" stroke="none"/>' +
    '<circle cx="108" cy="60.5" r="2.6" fill="#252c27" stroke="none"/>'
  ],
  'summer-damselfly': ['water',
    '<path d="M26 122C36 100 50 86 64 76" stroke="#5a8052" stroke-width="1.7"/>' +
    '<path fill="url(#g-water)" fill-opacity=".68" d="M78 60C58 46 34 40 24 46C20 50 32 60 54 64C64 66 72 65 78 63Z"/>' +
    '<path fill="url(#g-water)" fill-opacity=".68" d="M82 60C102 46 126 40 136 46C140 50 128 60 106 64C96 66 88 65 82 63Z"/>' +
    '<path fill="url(#g-water)" fill-opacity=".52" d="M78 66C60 64 40 68 34 74C32 78 44 82 60 76C68 73 74 70 78 68Z"/>' +
    '<path fill="url(#g-water)" fill-opacity=".52" d="M82 66C100 64 120 68 126 74C128 78 116 82 100 76C92 73 86 70 82 68Z"/>' +
    '<path fill="url(#g-indigo)" d="M77 48C77 44 83 44 83 48L81.5 118C81.2 121 78.8 121 78.5 118Z"/>' +
    '<circle cx="76.5" cy="43" r="4" fill="url(#g-water)"/><circle cx="83.5" cy="43" r="4" fill="url(#g-water)"/>'
  ],
  'autumn-pheasant': ['gold',
    SHADOW +
    '<path fill="url(#g-fur)" d="M58 84L14 102L18 109L68 92Z"/>' +
    '<path fill="url(#g-clay)" d="M56 84C56 66 72 56 94 58C108 60 116 70 112 82C108 94 92 98 72 95C62 94 56 90 56 84Z"/>' +
    '<path fill="url(#g-gold)" d="M64 82C74 71 90 68 102 74C96 84 80 88 64 82Z"/>' +
    '<path fill="url(#g-pine)" d="M100 64C102 48 110 38 120 40C128 41 131 48 128 55C124 62 114 68 106 70Z"/>' +
    '<path d="M101 58C107 59 113 58 118 56" stroke="#f5f0e2" stroke-width="2.6"/>' +
    '<ellipse cx="122" cy="48" rx="4.5" ry="3.2" fill="url(#g-lacquer)" stroke="none"/>' +
    '<path fill="url(#g-gold)" d="M128 47L140 50L128 53Z"/>' +
    '<circle cx="123" cy="47" r="1.9" fill="#252c27" stroke="none"/>' +
    '<path d="M80 95L78 116M92 94L94 116M72 116H85M88 116H100" stroke="#6c5842" stroke-width="1.6"/>'
  ],
  'autumn-squirrel': ['ochre',
    SHADOW +
    '<path fill="url(#g-clay)" d="M58 94C32 90 22 66 32 44C40 28 58 26 66 36C72 44 66 56 58 58C50 60 50 74 62 84Z"/>' +
    '<path fill="url(#g-clay)" d="M58 98C56 78 70 64 88 64C102 64 112 74 112 88C112 102 98 112 78 112C66 112 58 106 58 98Z"/>' +
    '<path fill="url(#g-fur-l)" stroke="none" d="M88 76C98 78 106 86 106 98C98 104 86 104 80 96C80 86 84 80 88 76Z"/>' +
    '<path fill="url(#g-clay)" d="M90 66C90 52 102 44 114 48C124 51 128 58 124 65C118 72 104 74 92 70Z"/>' +
    '<path fill="url(#g-clay)" d="M98 48L96 36L106 46Z"/>' +
    '<circle cx="114" cy="56" r="2.3" fill="#262c27" stroke="none"/>' +
    '<circle cx="125" cy="60" r="2" fill="#262c27" stroke="none"/>' +
    '<path d="M104 78L114 82L108 88" stroke="#6e4429" stroke-width="1.6"/>'
  ],
  'autumn-waxwing': ['gold',
    '<path d="M20 112C54 102 98 92 142 82" stroke="#785236" stroke-width="2.1"/>' +
    '<path fill="url(#g-lacquer)" d="M122 86C128 74 139 71 146 76C140 86 130 89 122 86Z"/>' +
    '<path fill="url(#g-slate)" d="M52 80L24 92L28 97L59 88Z"/>' +
    '<path d="M24 92L28 97" stroke="#dfad44" stroke-width="3.2"/>' +
    '<path fill="url(#g-fur)" d="M54 78C57 60 73 48 93 49C105 50 112 57 110 67C108 81 93 92 74 90C63 89 54 84 54 78Z"/>' +
    '<path fill="url(#g-fur)" d="M95 49L82 34L103 46Z"/>' +
    '<path fill="url(#g-slate)" d="M62 75C72 65 86 63 97 68C91 77 77 82 62 75Z"/>' +
    '<circle cx="72" cy="76" r="3" fill="url(#g-lacquer)" stroke="none"/>' +
    '<path fill="url(#g-slate)" d="M109 55L120 58L109 61Z"/>' +
    '<circle cx="101" cy="54" r="2.2" fill="#252c27" stroke="none"/>' +
    '<path d="M77 90L75 102M86 89L88 100" stroke="#5b4432" stroke-width="1.35"/>'
  ],
  'winter-hare': ['stone',
    SHADOW +
    '<circle cx="42" cy="96" r="8" fill="url(#g-ivory)"/>' +
    '<path fill="url(#g-ivory)" d="M44 96C42 74 60 58 84 60C102 62 114 72 116 88C118 102 104 114 82 114C60 114 45 108 44 96Z"/>' +
    '<path fill="url(#g-ivory)" d="M92 66C92 52 104 44 116 48C126 52 130 62 124 70C118 76 104 76 94 72Z"/>' +
    '<path fill="url(#g-ivory)" d="M98 49C92 32 88 20 94 18C100 16 106 28 108 46Z"/>' +
    '<path fill="url(#g-ivory)" d="M106 49C106 32 108 20 114 20C120 20 120 34 115 48Z"/>' +
    '<path fill="url(#g-slate)" stroke="none" d="M91 25C91 20 93 18 96 19C98 20 99 24 100 28Z"/>' +
    '<path fill="url(#g-slate)" stroke="none" d="M109 26C110 21 113 20 116 21C118 22 118 26 117 30Z"/>' +
    '<circle cx="115" cy="57" r="2.5" fill="#252c27" stroke="none"/>' +
    '<circle cx="126" cy="63" r="2.1" fill="#d99a98" stroke="none"/>'
  ],
  'winter-fox': ['stone',
    SHADOW +
    '<path fill="url(#g-lacquer)" d="M44 90C24 88 14 72 22 58C28 48 40 52 44 64C48 74 52 84 56 88Z"/>' +
    '<path fill="url(#g-ivory)" stroke="none" d="M18 68C16 61 20 55 26 54C30 56 30 64 25 70Z"/>' +
    '<path fill="url(#g-lacquer)" d="M48 92C48 72 64 62 88 64C102 65 112 62 118 54C122 48 130 50 138 56C140 58 138 62 132 64C124 68 118 76 114 86L112 116H104L102 92C90 94 74 94 64 92L58 116H50Z"/>' +
    '<path fill="url(#g-ivory)" stroke="none" d="M96 74C104 72 112 72 116 78C112 86 104 92 94 90Z"/>' +
    '<path fill="url(#g-lacquer)" d="M112 54L110 34L120 48Z"/><path fill="url(#g-lacquer)" d="M118 52L122 34L128 50Z"/>' +
    '<path fill="url(#g-slate)" stroke="none" d="M110 40L110 34L115 41ZM121 40L122 34L125 41Z"/>' +
    '<circle cx="125" cy="56" r="2.1" fill="#252c27" stroke="none"/>' +
    '<circle cx="138" cy="58" r="2.1" fill="#252c27" stroke="none"/>'
  ],
  'winter-magpie': ['stone',
    '<path d="M18 114C52 104 96 96 142 86" stroke="#6c5a4a" stroke-width="2.1"/>' +
    '<path fill="url(#g-indigo)" d="M54 84L14 104L19 110L62 91Z"/>' +
    '<path fill="url(#g-slate)" d="M54 80C56 62 72 48 94 49C106 50 113 57 110 67C107 82 92 92 73 90C62 89 54 85 54 80Z"/>' +
    '<path fill="url(#g-ivory)" stroke="none" d="M64 80C74 74 88 73 98 78C94 87 80 91 66 87Z"/>' +
    '<path fill="url(#g-ivory)" d="M72 66C82 62 92 62 98 66C92 71 80 72 72 66Z"/>' +
    '<path fill="url(#g-slate)" d="M109 55L122 58L109 62Z"/>' +
    '<circle cx="101" cy="54" r="2.2" fill="#f5f3ec" stroke="none"/>' +
    '<circle cx="101" cy="54" r="1.3" fill="#232825" stroke="none"/>' +
    '<path d="M78 90L76 104M87 89L89 102" stroke="#3c4246" stroke-width="1.45"/>'
  ],
  'village-cat': ['ochre',
    SHADOW +
    '<path d="M40 94C24 88 18 68 26 52C30 44 38 42 41 48" stroke="#8a643d" stroke-width="4.2" fill="none"/>' +
    '<path fill="url(#g-fur)" d="M40 94C40 72 56 60 80 62C96 63 108 68 114 82C118 94 114 112 104 115H94L92 98C80 100 66 100 56 98L52 115H44C41 112 40 104 40 94Z"/>' +
    '<path fill="url(#g-ivory)" stroke="none" d="M84 74C96 72 108 76 110 90C106 98 94 102 82 98Z"/>' +
    '<path fill="url(#g-fur)" d="M88 64C88 46 102 36 118 40C130 43 136 55 130 66C124 76 106 78 92 72Z"/>' +
    '<path fill="url(#g-fur)" d="M94 46L90 26L106 39Z"/><path fill="url(#g-fur)" d="M114 40L124 25L128 46Z"/>' +
    '<path fill="url(#g-ivory)" stroke="none" d="M108 58C116 56 124 58 126 64C122 69 112 70 106 66Z"/>' +
    '<circle cx="110" cy="53" r="2.2" fill="#252c27" stroke="none"/><circle cx="123" cy="54" r="2.2" fill="#252c27" stroke="none"/>' +
    '<circle cx="117" cy="60" r="2.0" fill="#d98b82" stroke="none"/>' +
    '<path d="M100 60L88 58M100 64L89 65M128 60L140 58M128 64L139 65" stroke="#5c4734" stroke-width="1.05"/>'
  ],
  'mountain-sika-deer': ['ochre',
    SHADOW +
    '<path fill="url(#g-fur)" d="M40 88C40 70 54 62 78 63C92 64 102 62 108 50L116 32C122 30 128 32 134 38C136 42 133 46 126 48L114 68C112 78 108 86 104 88L106 118H99L95 89C82 91 66 91 56 88L50 118H43L46 88Z"/>' +
    '<path fill="url(#g-ivory)" stroke="none" d="M56 84C68 88 82 88 94 85C84 80 68 80 56 84Z"/>' +
    '<circle cx="62" cy="72" r="2.6" fill="url(#g-ivory)" stroke="none"/><circle cx="74" cy="70" r="2.6" fill="url(#g-ivory)" stroke="none"/><circle cx="85" cy="73" r="2.4" fill="url(#g-ivory)" stroke="none"/><circle cx="68" cy="78" r="2.1" fill="url(#g-ivory)" stroke="none"/>' +
    '<path d="M114 34C108 22 104 16 100 12M110 24L102 22M120 33C124 21 128 15 134 12M124 23L132 22" stroke="#7c6348" stroke-width="1.9"/>' +
    '<path fill="url(#g-fur)" d="M110 38L102 30L112 34Z"/>' +
    '<circle cx="123" cy="39" r="2.0" fill="#252c27" stroke="none"/>'
  ],
  'mountain-macaque': ['green',
    SHADOW +
    '<path d="M44 92C24 88 18 66 28 52C36 42 46 48 44 60" stroke="#7d5c3d" stroke-width="3.4" fill="none"/>' +
    '<path fill="url(#g-fur)" d="M44 94C44 74 58 58 80 56C96 55 108 64 112 78C114 90 110 108 104 116H94L92 94C80 96 66 96 58 94L54 116H46Z"/>' +
    '<path fill="url(#g-fur)" d="M84 54C84 38 98 30 112 34C124 38 128 50 122 60C114 70 96 70 86 62Z"/>' +
    '<path fill="url(#g-peach)" stroke="none" opacity=".82" d="M98 44C106 40 118 42 121 52C120 60 110 64 100 60Z"/>' +
    '<circle cx="106" cy="49" r="2.1" fill="#252c27" stroke="none"/><circle cx="116" cy="50" r="2.1" fill="#252c27" stroke="none"/>' +
    '<path d="M108 57C111 59 114 59 116 57" stroke="#6d4c34" stroke-width="1.2"/>'
  ],
  'mountain-hawk': ['gold',
    '<path fill="url(#g-slate)" d="M18 52C44 46 66 52 80 64C94 52 116 46 142 52C130 68 112 78 90 80L80 96L70 80C48 78 30 68 18 52Z"/>' +
    '<path fill="url(#g-fur)" d="M30 56C50 54 66 60 80 70C94 60 110 54 130 56C120 66 106 73 90 74L80 86L70 74C54 73 40 66 30 56Z"/>' +
    '<path fill="url(#g-fur)" d="M68 80L60 112L80 104L100 112L92 80Z"/>' +
    '<path fill="url(#g-ivory)" d="M72 62C76 54 84 54 88 62C86 72 74 72 72 62Z"/>' +
    '<path fill="url(#g-gold)" d="M77 56L80 46L83 56Z"/>' +
    '<circle cx="77" cy="60" r="1.7" fill="#252c27" stroke="none"/><circle cx="83" cy="60" r="1.7" fill="#252c27" stroke="none"/>'
  ],
  'mountain-partridge': ['green',
    SHADOW +
    '<path fill="url(#g-fur)" d="M38 88C40 66 58 52 84 54C102 55 114 64 114 80C114 96 98 106 76 104C54 103 38 98 38 88Z"/>' +
    '<path fill="url(#g-ivory)" stroke="none" opacity=".82" d="M84 64C96 62 108 66 110 78C104 88 92 92 80 88Z"/>' +
    '<path fill="url(#g-fur)" d="M38 84L20 74L28 92L42 94Z"/>' +
    '<path fill="url(#g-fur)" d="M92 56C94 42 106 36 118 40C126 44 126 54 118 60C110 64 98 64 92 56Z"/>' +
    '<path fill="url(#g-gold)" d="M124 47L136 51L123 54Z"/>' +
    '<circle cx="115" cy="47" r="2.1" fill="#252c27" stroke="none"/>' +
    '<path d="M74 104L70 118M86 104L90 118M64 118H76M84 118H96" stroke="#85653d" stroke-width="1.6"/>'
  ],
  'mountain-crane': ['water',
    SHADOW +
    '<path d="M74 88L70 120M86 88L90 120M64 120H76M84 120H96" stroke="#424a4c" stroke-width="1.7"/>' +
    '<path fill="url(#g-ivory)" d="M44 74C52 56 76 52 98 62C108 66 112 78 102 86C88 94 60 92 44 82Z"/>' +
    '<path fill="url(#g-slate)" d="M44 74C34 78 26 86 24 94C36 92 48 88 58 84Z"/>' +
    '<path d="M98 64C106 48 102 34 112 26" stroke="#3c4446" stroke-width="6.5" fill="none"/>' +
    '<circle cx="114" cy="26" r="7.5" fill="url(#g-ivory)"/>' +
    '<path fill="url(#g-lacquer)" stroke="none" d="M108 21C112 17 118 17 120 22C116 23 111 23 108 21Z"/>' +
    '<path fill="url(#g-gold)" d="M121 25L142 29L120 31Z"/>' +
    '<circle cx="116" cy="26" r="1.7" fill="#252c27" stroke="none"/>'
  ],
  'village-alleys': ['stone',
    SHADOW +
    '<path fill="url(#g-stone)" d="M22 118C44 96 62 82 78 66C92 52 108 42 136 34L142 42C116 52 102 64 90 78C76 94 60 108 44 122Z"/>' +
    '<path fill="url(#g-thatch)" d="M68 78C54 68 38 62 20 58L24 50C44 54 62 62 76 72Z"/>' +
    '<path fill="url(#g-thatch)" d="M88 74C104 82 120 92 138 104L132 112C114 98 98 88 82 80Z"/>' +
    '<path fill="url(#g-stone)" d="M72 48H86V70H72Z"/>' +
    '<path d="M40 108L56 94M64 86L76 74M98 58L116 46" stroke="#626a5e" stroke-width="1.1" opacity=".75"/>' +
    '<path d="M112 72C116 62 122 56 128 54M118 76C124 68 130 64 136 62" stroke="#5a8052" stroke-width="1.6"/>'
  ]
};

function sanitizeId(raw) {
  return String(raw || 'leaf').replace(/[^a-z0-9_-]/gi, '');
}

export function renderFieldGuideSVG(icon, entryId) {
  const useEntry = entryId && Object.prototype.hasOwnProperty.call(ENTRY_ICONS, entryId);
  const spec = useEntry
    ? ENTRY_ICONS[entryId]
    : (Object.prototype.hasOwnProperty.call(BASE_ICONS, icon) ? BASE_ICONS[icon] : BASE_ICONS.leaf);
  const uid = sanitizeId(useEntry ? 'e-' + entryId : (Object.prototype.hasOwnProperty.call(BASE_ICONS, icon) ? icon : 'leaf'));
  const [washKey, rawBody] = spec;
  const [washA, washB] = WASH_TINTS[washKey] || WASH_TINTS.green;

  const usedGrads = [];
  for (const gId of Object.keys(GRADIENTS)) {
    if (rawBody.includes('url(#' + gId + ')')) {
      usedGrads.push(GRADIENTS[gId].replace('id="' + gId + '"', 'id="fg-' + uid + '-' + gId + '"'));
    }
  }
  const washId = 'fg-' + uid + '-wash';
  const defs =
    '<defs>' +
    '<radialGradient id="' + washId + '" cx="50%" cy="48%" r="48%">' +
    '<stop offset="0%" stop-color="' + washA + '" stop-opacity=".34"/>' +
    '<stop offset="62%" stop-color="' + washB + '" stop-opacity=".16"/>' +
    '<stop offset="100%" stop-color="' + washB + '" stop-opacity="0"/>' +
    '</radialGradient>' +
    usedGrads.join('') +
    '</defs>';

  const body = rawBody.replace(/url\(#(g-[a-z0-9-]+)\)/g, 'url(#fg-' + uid + '-$1)');

  return (
    '<svg viewBox="0 0 160 144" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" ' +
    'fill="none" stroke="#36463b" stroke-width="1.45" stroke-linecap="round" stroke-linejoin="round">' +
    defs +
    '<circle cx="80" cy="72" r="58" fill="url(#' + washId + ')" stroke="none"/>' +
    body +
    '</svg>'
  );
}
