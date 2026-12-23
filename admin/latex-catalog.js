// ============================================================
// LaTeX 代码表：网站（KaTeX）认识的所有命令，附中文说明
//   代码表页面（scripts/admin-cheatsheet.mjs）和编辑器补全（admin.js，排在常用命令后面）共用
//   常用命令的补全顺序和模板在 latex-commands.js；自己的缩写在 snippets.json
//   KaTeX 升级后跑 npm run test:writing，漏掉的新命令会列出来
//
// 写法（一行一个命令，命令不写开头的反斜杠）：
//   @@ 大节        @ 小组 [rare]        rare：不常用，页面上默认收起
//   命令 字符 说明 :: 示例                          字符可以省略；示例不写就直接渲染命令本身，写 - 表示没有效果可看
//   命令 => 代码 // 说明 :: 示例                    代码里 #{x} 是空位，补全后按 Tab 跳；空位里不能再有花括号
// ============================================================
const SOURCE = String.raw`
@@ 希腊字母与字母
@ 小写希腊字母
alpha α
beta β
gamma γ
delta δ
epsilon ϵ 另一种写法是 \varepsilon
varepsilon ε
zeta ζ
eta η
theta θ
vartheta ϑ
iota ι
kappa κ
varkappa ϰ
lambda λ
mu μ
nu ν
xi ξ
omicron ο
pi π
varpi ϖ
rho ρ
varrho ϱ
sigma σ
varsigma ς
tau τ
upsilon υ
phi ϕ 另一种写法是 \varphi
varphi φ
chi χ
psi ψ
omega ω
digamma ϝ
@ 大写希腊字母
Gamma Γ
Delta Δ
Theta Θ
Lambda Λ
Xi Ξ
Pi Π
Sigma Σ
Upsilon Υ
Phi Φ
Psi Ψ
Omega Ω
@ 大写斜体希腊字母 rare
varGamma
varDelta
varTheta
varLambda
varXi
varPi
varSigma
varUpsilon
varPhi
varPsi
varOmega
@ 其他字母
ell ℓ 手写体 l
hbar ℏ 约化 Planck 常数
hslash ℏ 约化 Planck 常数（斜杠）
Re ℜ 实部
Im ℑ 虚部
aleph ℵ 阿列夫（基数）
beth ℶ 希伯来字母 beth
gimel ℷ 希伯来字母 gimel
daleth ℸ 希伯来字母 daleth
wp ℘ Weierstrass ℘ 函数
imath ı 没有点的 i（戴帽子用） :: \hat{\imath}
jmath ȷ 没有点的 j（戴帽子用） :: \hat{\jmath}
partial ∂ 偏导
nabla ∇ 梯度、散度
eth ð 拉丁字母 eth
mho ℧ 姆欧
Finv Ⅎ 倒写的 F
Game ⅁ 倒写的 G
Bbbk 黑板体 k（域）
@@ 运算符
@ 常用运算
cdot · 点乘
times × 乘、叉乘、直积
div ÷ 除
pm ± 正负
mp ∓ 负正
ast ∗ 星号、卷积
star ⋆ 五角星运算
circ ∘ 复合、角度的圈
bullet • 实心点
cup ∪ 并集
cap ∩ 交集
setminus ∖ 差集
land ∧ 且
lor ∨ 或
wedge ∧ 楔积、且
vee ∨ 或、上确界
neg ¬ 非
lnot ¬ 非
oplus ⊕ 直和、异或
otimes ⊗ 张量积
odot ⊙ 圆点积
dagger † 共轭转置
bmod 模（二元运算） :: a \bmod b
mod 模（带空格） :: a \mod b
@ 其他运算 rare
ominus ⊖ 圈减
oslash ⊘ 圈除
uplus ⊎ 多重集的并
sqcup ⊔ 方并、不交并
sqcap ⊓ 方交
amalg ⨿ 余积、不交并
wr ≀ 圈积
diamond ⋄ 菱形运算
bigcirc ◯ 大圈
ddagger ‡ 双剑号
ddag ‡ 双剑号，同 \ddagger
dag † 剑号，同 \dagger
minuso ⦵ 横线圈、标准状态
triangleleft ◃ 左三角
triangleright ▹ 右三角
bigtriangleup △ 大上三角
bigtriangledown ▽ 大下三角
smallsetminus ∖ 小差集
dotplus ∔ 点加
divideontimes ⋇ 除乘
centerdot ⋅ 居中点
ltimes ⋉ 半直积（左）
rtimes ⋊ 半直积（右）
leftthreetimes ⋋ 左半直积
rightthreetimes ⋌ 右半直积
Cap ⋒ 双交
Cup ⋓ 双并
doublecap ⋒ 双交，同 \Cap
doublecup ⋓ 双并，同 \Cup
curlywedge ⋏ 弯的且
curlyvee ⋎ 弯的或
barwedge ⊼ 与非
veebar ⊻ 异或
doublebarwedge ⩞ 双横线的且
boxplus ⊞ 方加
boxminus ⊟ 方减
boxtimes ⊠ 方乘、外张量积
boxdot ⊡ 方点
circledcirc ⊚ 圈中圈
circledast ⊛ 圈星
circleddash ⊝ 圈横
intercal ⊺ 转置、内插
And & 与号，两边留空 :: a \And b
lhd ⊲ 正规子群（运算符间距）
rhd ⊳ 反向正规子群（运算符间距）
unlhd ⊴ 正规子群或相等
unrhd ⊵ 反向，或相等
@@ 关系符号
@ 相等与近似
neq ≠ 不等于
ne ≠ 不等于，同 \neq
equiv ≡ 恒等、同余
approx ≈ 约等于
sim ∼ 相似、等价、同分布
simeq ≃ 同伦、渐近相等
cong ≅ 全等、同构
propto ∝ 正比于
doteq ≐ 趋近、定义为
triangleq ≜ 定义为
asymp ≍ 渐近同阶
coloneqq ≔ 定义为
eqqcolon ≕ 反向的定义为
@ 大小
leqslant ⩽ 小于等于
geqslant ⩾ 大于等于
leq ≤ 小于等于
geq ≥ 大于等于
le ≤ 同 \leq
ge ≥ 同 \geq
lt < 小于（HTML 里安全的 <）
gt > 大于（HTML 里安全的 >）
ll ≪ 远小于
gg ≫ 远大于
lll ⋘ 远远小于
ggg ⋙ 远远大于
leqq ≦ 小于等于（双线）
geqq ≧ 大于等于（双线）
lesssim ≲ 小于约等于
gtrsim ≳ 大于约等于
@ 集合与整除
in ∈ 属于
notin ∉ 不属于
ni ∋ 包含元素
subseteq ⊆ 子集
subsetneq ⊊ 真子集
subset ⊂ 子集（是否允许相等有歧义）
supseteq ⊇ 包含
supsetneq ⊋ 真包含
supset ⊃ 包含（是否允许相等有歧义）
nsubseteq ⊈ 不是子集
nsupseteq ⊉ 不包含
mid ∣ 整除、使得
nmid ∤ 不整除
parallel ∥ 平行
nparallel ∦ 不平行
perp ⊥ 垂直、互素
@ 推理
vdash ⊢ 可推出
dashv ⊣ 左伴随
models ⊨ 满足、语义推出
vDash ⊨ 语义推出
Vdash ⊩ 力迫
Vvdash ⊪ 三竖线推出
nvdash ⊬ 不能推出
nvDash ⊭ 不满足
nVdash ⊮ 不力迫
nVDash ⊯ 双竖线的否定
@ 次序
prec ≺ 先于
succ ≻ 后于
preceq ⪯ 先于或等于
succeq ⪰ 后于或等于
preccurlyeq ≼ 先于或等于（弯）
succcurlyeq ≽ 后于或等于（弯）
precsim ≾ 先于或相似
succsim ≿ 后于或相似
precapprox ⪷ 先于或约等于
succapprox ⪸ 后于或约等于
curlyeqprec ⋞ 等于或先于（弯）
curlyeqsucc ⋟ 等于或后于（弯）
vartriangleleft ⊲ 正规子群
vartriangleright ⊳ 反向正规子群
trianglelefteq ⊴ 正规子群或相等
trianglerighteq ⊵ 反向，或相等
blacktriangleleft ◀ 黑左三角
blacktriangleright ▶ 黑右三角
@ 更多相等与近似 rare
approxeq ≊ 约等或相等
thickapprox ≈ 粗约等
thicksim ∼ 粗相似
backsim ∽ 反写相似
backsimeq ⋍ 反写同伦
eqsim ≂ 等于或相似
bumpeq ≏ 凸起等号
Bumpeq ≎ 双凸起等号
circeq ≗ 圈等号
eqcirc ≖ 等号中圈
doteqdot ≑ 上下点等号
Doteq ≑ 上下点等号，同 \doteqdot
risingdotseq ≓ 上升点等号
fallingdotseq ≒ 下降点等号
varpropto ∝ 正比于（另一种）
between ≬ 介于
pitchfork ⋔ 横截
smile ⌣ 弧（上弯）
frown ⌢ 弧（下弯）
smallsmile ⌣ 小弧（上弯）
smallfrown ⌢ 小弧（下弯）
bowtie ⋈ 蝴蝶结、纤维积
Join ⋈ 连接
shortmid ∣ 短竖线
shortparallel ∥ 短平行线
owns ∋ 包含元素，同 \ni
backepsilon ∍ 反写 ε、使得
multimap ⊸ 线性蕴涵
origof ⊶ 原像（实心在左）
imageof ⊷ 像（实心在右）
@ 更多大小 rare
eqslantless ⪕ 等于或小于（斜）
eqslantgtr ⪖ 等于或大于（斜）
lessapprox ⪅ 小于或约等于
gtrapprox ⪆ 大于或约等于
lessdot ⋖ 小于加点、覆盖
gtrdot ⋗ 大于加点
llless ⋘ 远远小于，同 \lll
gggtr ⋙ 远远大于，同 \ggg
lessgtr ≶ 小于或大于
gtrless ≷ 大于或小于
lesseqgtr ⋚ 小于等于或大于
gtreqless ⋛ 大于等于或小于
lesseqqgtr ⪋ 小于等于（双线）或大于
gtreqqless ⪌ 大于等于（双线）或小于
@ 更多集合 rare
subseteqq ⫅ 子集（双线）
supseteqq ⫆ 包含（双线）
Subset ⋐ 双子集
Supset ⋑ 双包含
sqsubset ⊏ 方子集
sqsupset ⊐ 方包含
sqsubseteq ⊑ 方子集或相等
sqsupseteq ⊒ 方包含或相等
@ 否定 rare
nless ≮ 不小于
ngtr ≯ 不大于
nleq ≰ 不小于等于
ngeq ≱ 不大于等于
nleqslant 不小于等于（斜）
ngeqslant 不大于等于（斜）
nleqq 不小于等于（双线）
ngeqq 不大于等于（双线）
lneq ⪇ 小于但不等于
gneq ⪈ 大于但不等于
lneqq ≨ 小于但不等于（双线）
gneqq ≩ 大于但不等于（双线）
lvertneqq 小于但不等于（竖线）
gvertneqq 大于但不等于（竖线）
lnsim ⋦ 小于但不相似
gnsim ⋧ 大于但不相似
lnapprox ⪉ 小于但不约等于
gnapprox ⪊ 大于但不约等于
nprec ⊀ 不先于
nsucc ⊁ 不后于
npreceq ⋠ 不先于或等于
nsucceq ⋡ 不后于或等于
precneqq ⪵ 先于但不等于
succneqq ⪶ 后于但不等于
precnsim ⋨ 先于但不相似
succnsim ⋩ 后于但不相似
precnapprox ⪹ 先于但不约等于
succnapprox ⪺ 后于但不约等于
nsim ≁ 不相似
ncong ≆ 不全等、不同构
nshortmid 短竖线的否定
nshortparallel 短平行线的否定
nsubseteqq 不是子集（双线）
nsupseteqq 不包含（双线）
subsetneqq ⫋ 真子集（双线）
supsetneqq ⫌ 真包含（双线）
varsubsetneq 真子集（另一种）
varsupsetneq 真包含（另一种）
varsubsetneqq 真子集（双线，另一种）
varsupsetneqq 真包含（双线，另一种）
ntriangleleft ⋪ 不是正规子群
ntriangleright ⋫ 反向的否定
ntrianglelefteq ⋬ 不是正规子群或相等
ntrianglerighteq ⋭ 反向的否定，或相等
notni ∌ 不包含元素
@ 冒号类 rare
colon : 映射的冒号 :: f\colon A\to B
vcentcolon ∶ 居中的冒号
ordinarycolon 普通冒号
ratio 比
dblcolon ∷ 双冒号
coloncolon ∷ 双冒号，同 \dblcolon
Coloneqq 双冒号等于
coloneq 冒号减
Coloneq 双冒号减
Eqqcolon 等于双冒号
eqcolon 减冒号
Eqcolon 减双冒号
colonapprox 冒号约等于
Colonapprox 双冒号约等于
colonsim 冒号相似
Colonsim 双冒号相似
colonequals 冒号等于
coloncolonequals 双冒号等于
equalscolon 等于冒号
equalscoloncolon 等于双冒号
colonminus 冒号减
coloncolonminus 双冒号减
minuscolon 减冒号
minuscoloncolon 减双冒号
coloncolonapprox 双冒号约等于
coloncolonsim 双冒号相似
simcolon 相似冒号
simcoloncolon 相似双冒号
approxcolon 约等于冒号
approxcoloncolon 约等于双冒号
@@ 箭头与逻辑
@ 逻辑
forall ∀ 任意
exists ∃ 存在
nexists ∄ 不存在
implies ⟹ 推出
impliedby ⟸ 被推出
iff ⟺ 当且仅当
therefore ∴ 所以
because ∵ 因为
top ⊤ 真、最大元
bot ⊥ 假、最小元
@ 常用箭头
to → 趋于、映射
gets ← 左箭头，同 \leftarrow
mapsto ↦ 元素的对应
longmapsto ⟼ 元素的对应（长）
rightarrow → 右箭头
leftarrow ← 左箭头
leftrightarrow ↔ 双向箭头
Rightarrow ⇒ 双线右箭头
Leftarrow ⇐ 双线左箭头
Leftrightarrow ⇔ 双线双向箭头
longrightarrow ⟶ 长右箭头
longleftarrow ⟵ 长左箭头
longleftrightarrow ⟷ 长双向箭头
Longrightarrow ⟹ 双线长右箭头
Longleftarrow ⟸ 双线长左箭头
Longleftrightarrow ⟺ 双线长双向箭头
hookrightarrow ↪ 嵌入、单射
hookleftarrow ↩ 反向嵌入
twoheadrightarrow ↠ 满射
twoheadleftarrow ↞ 反向满射
rightarrowtail ↣ 单射
leftarrowtail ↢ 反向单射
uparrow ↑ 上箭头、递增
downarrow ↓ 下箭头、递减
updownarrow ↕ 上下箭头
Uparrow ⇑ 双线上箭头
Downarrow ⇓ 双线下箭头
Updownarrow ⇕ 双线上下箭头
nearrow ↗ 右上箭头
searrow ↘ 右下箭头
swarrow ↙ 左下箭头
nwarrow ↖ 左上箭头
@ 其他箭头 rare
mapsfrom ↤ 反向的元素对应
rightharpoonup ⇀ 右半箭头（上）、弱收敛
rightharpoondown ⇁ 右半箭头（下）
leftharpoonup ↼ 左半箭头（上）
leftharpoondown ↽ 左半箭头（下）
rightleftharpoons ⇌ 可逆反应
leftrightharpoons ⇋ 可逆反应（反）
upharpoonright ↾ 限制
upharpoonleft ↿ 上半箭头（左）
downharpoonright ⇂ 下半箭头（右）
downharpoonleft ⇃ 下半箭头（左）
restriction ↾ 限制，同 \upharpoonright
rightrightarrows ⇉ 两条右箭头
leftleftarrows ⇇ 两条左箭头
upuparrows ⇈ 两条上箭头
downdownarrows ⇊ 两条下箭头
rightleftarrows ⇄ 右左箭头
leftrightarrows ⇆ 左右箭头
Rrightarrow ⇛ 三线右箭头
Lleftarrow ⇚ 三线左箭头
dashrightarrow ⇢ 虚线右箭头
dashleftarrow ⇠ 虚线左箭头
rightsquigarrow ⇝ 波浪右箭头
leadsto ⇝ 导致，同 \rightsquigarrow
leftrightsquigarrow ↭ 波浪双向箭头
looparrowright ↬ 绕圈右箭头
looparrowleft ↫ 绕圈左箭头
curvearrowright ↷ 弯右箭头
curvearrowleft ↶ 弯左箭头
circlearrowright ↻ 顺时针圈
circlearrowleft ↺ 逆时针圈
Rsh ↱ 右转上箭头
Lsh ↰ 左转上箭头
nrightarrow ↛ 右箭头的否定
nleftarrow ↚ 左箭头的否定
nleftrightarrow ↮ 双向箭头的否定
nRightarrow ⇏ 推不出
nLeftarrow ⇍ 反向推不出
nLeftrightarrow ⇎ 不等价
@ 带字的箭头
xrightarrow => \xrightarrow{#{f}} // 带字右箭头
xleftarrow => \xleftarrow{#{f}} // 带字左箭头
xRightarrow => \xRightarrow{#{f}} // 带字双线右箭头
xLeftarrow => \xLeftarrow{#{f}} // 带字双线左箭头
xleftrightarrow => \xleftrightarrow{#{f}} // 带字双向箭头
xLeftrightarrow => \xLeftrightarrow{#{f}} // 带字双线双向箭头
xlongequal => \xlongequal{#{f}} // 带字等号
xmapsto => \xmapsto{#{f}} // 带字的元素对应
xhookrightarrow => \xhookrightarrow{#{f}} // 带字嵌入
xtwoheadrightarrow => \xtwoheadrightarrow{#{f}} // 带字满射
@ 其他带字的箭头 rare
xhookleftarrow => \xhookleftarrow{#{f}} // 带字反向嵌入
xtwoheadleftarrow => \xtwoheadleftarrow{#{f}} // 带字反向满射
xrightharpoonup => \xrightharpoonup{#{f}} // 带字右半箭头（上）
xrightharpoondown => \xrightharpoondown{#{f}} // 带字右半箭头（下）
xleftharpoonup => \xleftharpoonup{#{f}} // 带字左半箭头（上）
xleftharpoondown => \xleftharpoondown{#{f}} // 带字左半箭头（下）
xrightleftharpoons => \xrightleftharpoons{#{f}} // 带字可逆反应
xleftrightharpoons => \xleftrightharpoons{#{f}} // 带字可逆反应（反）
xtofrom => \xtofrom{#{f}} // 带字来回箭头
xrightleftarrows => \xrightleftarrows{#{f}} // 带字右左箭头
xrightequilibrium => \xrightequilibrium{#{f}} // 偏右的平衡
xleftequilibrium => \xleftequilibrium{#{f}} // 偏左的平衡
@@ 分式、根式与上下堆叠
@ 分式与组合数
frac => \frac{#{a}}{#{b}} // 分数
dfrac => \dfrac{#{a}}{#{b}} // 大分数（按块级大小）
tfrac => \tfrac{#{a}}{#{b}} // 小分数（按行内大小）
cfrac => \cfrac{#{a}}{#{b}} // 连分数 :: \cfrac{1}{1+\cfrac{1}{x}}
binom => \binom{#{n}}{#{k}} // 组合数
dbinom => \dbinom{#{n}}{#{k}} // 大组合数
tbinom => \tbinom{#{n}}{#{k}} // 小组合数
sqrt => \sqrt{#{x}} // 平方根
sqrt[] => \sqrt[#{n}]{#{x}} // n 次根
@ 上下加字
overset => \overset{#{a}}{#{x}} // 上方加字 :: \overset{\text{def}}{=}
underset => \underset{#{a}}{#{x}} // 下方加字 :: \underset{x}{\max}
stackrel => \stackrel{#{a}}{#{=}} // 关系符号上方加字
substack => \substack{#{a} \\ #{b}} // 多行下标 :: \sum_{\substack{i<n \\ j<m}}
@ 其他写法 rare
genfrac => \genfrac{[}{]}{0pt}{}{#{a}}{#{b}} // 自定义分数：左右括号、线粗、大小
over => {#{a} \over #{b}} // 分数，旧写法
above => {#{a} \above{#{2pt}} #{b}} // 指定线粗的分数
atop => {#{a} \atop #{b}} // 上下堆叠，没有分数线
choose => {#{n} \choose #{k}} // 组合数，旧写法
brace => {#{n} \brace #{k}} // 第二类 Stirling 数
brack => {#{n} \brack #{k}} // 第一类 Stirling 数
@@ 修饰
@ 单个字母上的记号
hat => \hat{#{x}} // 帽子：估计值、单位向量
bar => \bar{#{x}} // 横线：平均数、共轭
vec => \vec{#{v}} // 箭头：向量
tilde => \tilde{#{x}} // 波浪
dot => \dot{#{x}} // 一阶时间导数
ddot => \ddot{#{x}} // 二阶时间导数
dddot => \dddot{#{x}} // 三阶时间导数
ddddot => \ddddot{#{x}} // 四阶时间导数
check => \check{#{x}} // 倒帽子
breve => \breve{#{x}} // 短弧
acute => \acute{#{x}} // 右上撇
grave => \grave{#{x}} // 左上撇
mathring => \mathring{#{U}} // 圆圈：去心邻域、内部
@ 横跨多个字母
overline => \overline{#{AB}} // 上划线：共轭、闭包、线段
underline => \underline{#{AB}} // 下划线
widehat => \widehat{#{ABC}} // 宽帽子
widetilde => \widetilde{#{ABC}} // 宽波浪
overrightarrow => \overrightarrow{#{AB}} // 向量箭头
overleftarrow => \overleftarrow{#{AB}} // 上方左箭头
overbrace => \overbrace{#{a+b}}^{#{n}} // 上花括号
underbrace => \underbrace{#{a+b}}_{#{n}} // 下花括号
@ 划掉与加框
cancel => \cancel{#{x}} // 斜线划掉
bcancel => \bcancel{#{x}} // 反斜线划掉
xcancel => \xcancel{#{x}} // 叉掉
sout => \sout{#{abc}} // 横线划掉
boxed => \boxed{#{x}} // 方框
@ 其他修饰 rare
widecheck => \widecheck{#{ABC}} // 宽倒帽子
overleftrightarrow => \overleftrightarrow{#{AB}} // 上方双向箭头：直线
Overrightarrow => \Overrightarrow{#{AB}} // 上方双线右箭头
overleftharpoon => \overleftharpoon{#{AB}} // 上方左半箭头
overrightharpoon => \overrightharpoon{#{AB}} // 上方右半箭头
underrightarrow => \underrightarrow{#{AB}} // 下方右箭头
underleftarrow => \underleftarrow{#{AB}} // 下方左箭头
underleftrightarrow => \underleftrightarrow{#{AB}} // 下方双向箭头
utilde => \utilde{#{AB}} // 下方波浪
underbar => \underbar{#{X}} // 下划线
overbracket => \overbracket{#{a+b}}^{#{n}} // 上方括号
underbracket => \underbracket{#{a+b}}_{#{n}} // 下方括号
overgroup => \overgroup{#{AB}} // 上弧
undergroup => \undergroup{#{AB}} // 下弧
overlinesegment => \overlinesegment{#{AB}} // 上方线段
underlinesegment => \underlinesegment{#{AB}} // 下方线段
fbox => \fbox{#{abc}} // 方框，里面是文字
phase => \phase{#{-78^\circ}} // 相量的相角
angl => \angl{#{n}} // 精算记号
angln => \angln // 精算记号 n
@@ 大型运算符
@ 求和、积分等
sum ∑ 求和
prod ∏ 连乘
coprod ∐ 余积
int ∫ 积分
iint ∬ 二重积分
iiint ∭ 三重积分
oint ∮ 环路积分
bigcup ⋃ 许多集合的并
bigcap ⋂ 许多集合的交
bigoplus ⨁ 许多项的直和
bigotimes ⨂ 许多项的张量积
@ 其他 rare
oiint ∯ 闭曲面积分
oiiint ∰ 闭区域积分
intop ∫ 上下限在正上下方的积分 :: \intop_a^b
smallint ∫ 小积分号
bigvee ⋁ 大的或
bigwedge ⋀ 大的且
bigodot ⨀ 大圆点积
biguplus ⨄ 大的多重集并
bigsqcup ⨆ 大的不交并
@ 带上下限
sum_ => \sum_{#{i=1}}^{#{n}} // 求和
prod_ => \prod_{#{i=1}}^{#{n}} // 连乘
int_ => \int_{#{a}}^{#{b}} // 定积分
iint_ => \iint_{#{D}} // 二重积分
oint_ => \oint_{#{C}} // 环路积分
lim_ => \lim_{#{n \to \infty}} // 极限
sup_ => \sup_{#{x \in A}} // 上确界
inf_ => \inf_{#{x \in A}} // 下确界
max_ => \max_{#{x \in A}} // 最大值
min_ => \min_{#{x \in A}} // 最小值
@@ 函数与算子
@ 三角、指数、对数
sin 正弦
cos 余弦
tan 正切
cot 余切
sec 正割
csc 余割
arcsin 反正弦
arccos 反余弦
arctan 反正切
sinh 双曲正弦
cosh 双曲余弦
tanh 双曲正切
coth 双曲余切
ln 自然对数
log 对数
lg 常用对数
exp 指数函数
@ 极限与最值
lim 极限
limsup 上极限
liminf 下极限
sup 上确界
inf 下确界
max 最大值
min 最小值
argmax 取到最大值的点
argmin 取到最小值的点
varlimsup 上极限（上横线）
varliminf 下极限（下横线）
injlim 归纳极限
projlim 射影极限
varinjlim 归纳极限（箭头）
varprojlim 射影极限（箭头）
plim 依概率收敛
@ 代数
det 行列式
dim 维数
ker 核
hom 同态
deg 次数
gcd 最大公约数
arg 辐角
Pr 概率
@ 俄式等写法 rare
tg 正切
ctg 余切
cotg 余切
cosec 余割
arctg 反正切
arcctg 反余切
sh 双曲正弦
ch 双曲余弦
th 双曲正切
cth 双曲余切
@ 自定义算子
operatorname => \operatorname{#{rank}} // 自定义算子名
operatorname* => \operatorname*{#{esssup}}_{#{x}} // 自定义算子名，下标在正下方 :: \displaystyle\operatorname*{esssup}_{x}
pmod => \pmod{#{n}} // 同余 :: a \equiv b \pmod{n}
@ 指定按哪一类符号排 rare
operatornamewithlimits => \operatornamewithlimits{#{esssup}}_{#{x}} // 同 \operatorname*
pod => \pod{#{n}} // 同余，不写 mod :: a \equiv b \pod{n}
mathop => \mathop{#{A}}\limits_{#{x}} // 当大型运算符排
mathbin => \mathbin{#{x}} // 当二元运算符排（左右留空） :: a \mathbin{\#} b
mathrel => \mathrel{#{x}} // 当关系符号排 :: a \mathrel{\#} b
mathord => \mathord{#{=}} // 当普通符号排（不留空）
mathopen => \mathopen{#{|}} // 当左括号排 :: \mathopen{|} x
mathclose => \mathclose{#{|}} // 当右括号排 :: x \mathclose{|}
mathpunct => \mathpunct{#{:}} // 当标点排 :: a \mathpunct{:} b
mathinner => \mathinner{#{x}} // 当内部式子排 :: a \mathinner{\cdots} b
mathchoice => \mathchoice{#{D}}{#{T}}{#{S}}{#{SS}} // 四种大小各给一种写法
@@ 括号与定界符
@ 括号
langle ⟨ 尖括号（左）
rangle ⟩ 尖括号（右）
lfloor ⌊ 下取整（左）
rfloor ⌋ 下取整（右）
lceil ⌈ 上取整（左）
rceil ⌉ 上取整（右）
lvert | 绝对值（左）
rvert | 绝对值（右）
lVert ‖ 范数（左）
rVert ‖ 范数（右）
vert | 竖线
Vert ‖ 双竖线
{ 花括号（左）
} 花括号（右）
| ‖ 双竖线
backslash \ 反斜杠、商空间
@ 其他括号 rare
lbrace { 花括号（左），同 \{
rbrace } 花括号（右），同 \}
lbrack [ 方括号（左）
rbrack ] 方括号（右）
lparen ( 圆括号（左）
rparen ) 圆括号（右）
llbracket ⟦ 双方括号（左）
rrbracket ⟧ 双方括号（右）
lBrace ⦃ 双花括号（左）
rBrace ⦄ 双花括号（右）
lgroup ⟮ 扁圆括号（左）
rgroup ⟯ 扁圆括号（右）
lmoustache ⎰ 胡须括号（左）
rmoustache ⎱ 胡须括号（右）
ulcorner ┌ 左上角
urcorner ┐ 右上角
llcorner └ 左下角
lrcorner ┘ 右下角
@ 手动调大小
big 大一号，不分左右 :: \big|
Big 大两号，不分左右 :: \Big|
bigg 大三号，不分左右 :: \bigg|
Bigg 大四号，不分左右 :: \Bigg|
bigl 大一号，左括号 :: \bigl(
bigr 大一号，右括号 :: \bigr)
Bigl 大两号，左括号 :: \Bigl(
Bigr 大两号，右括号 :: \Bigr)
biggl 大三号，左括号 :: \biggl(
biggr 大三号，右括号 :: \biggr)
Biggl 大四号，左括号 :: \Biggl(
Biggr 大四号，右括号 :: \Biggr)
bigm 大一号，当关系符（使得的竖线） :: x \bigm| y
Bigm 大两号，当关系符 :: x \Bigm| y
biggm 大三号，当关系符 :: x \biggm| y
Biggm 大四号，当关系符 :: x \Biggm| y
middle 写在 \left 和 \right 中间，一样高 :: \left(\tfrac{a}{b}\middle|c\right)
@ 自动大小
left( => \left( \tfrac{a}{b} \right) // 圆括号
left[ => \left[ \tfrac{a}{b} \right] // 方括号
left\{ => \left\{ \tfrac{a}{b} \right\} // 花括号
left| => \left| \tfrac{a}{b} \right| // 竖线
left\| => \left\| \tfrac{a}{b} \right\| // 双竖线
left\langle => \left\langle \tfrac{a}{b} \right\rangle // 尖括号
left\lfloor => \left\lfloor \tfrac{a}{b} \right\rfloor // 下取整
left\lceil => \left\lceil \tfrac{a}{b} \right\rceil // 上取整
left. => \left. \tfrac{a}{b} \right|_{#{x=0}} // 只要一边：另一边写点
bigl( => \bigl( #{x} \bigr) // 大一号的圆括号
@ Dirac 记号与集合 rare
bra => \bra{#{\phi}} // 左矢
ket => \ket{#{\psi}} // 右矢
braket => \braket{#{\phi|\psi}} // 内积
Bra => \Bra{\tfrac{a}{b}} // 左矢，自动大小
Ket => \Ket{\tfrac{a}{b}} // 右矢，自动大小
Braket => \Braket{\phi | \tfrac{a}{b} | \psi} // 内积，自动大小
set => \set{#{x | x>0}} // 集合；编辑器里 \set 是自己的缩写
Set => \Set{x | x>\tfrac{1}{2}} // 集合，自动大小
@@ 环境
@ 对齐与分情况
begin{aligned} => \begin{aligned} #{a} &= #{b} \\ &= #{c} \end{aligned} // 多行，按 & 对齐
begin{cases} => \begin{cases} #{a} & #{x>0} \\[4pt] #{b} & #{x<0} \end{cases} // 分情况、方程组
begin{rcases} => \begin{rcases} #{a} \\[4pt] #{b} \end{rcases} // 花括号在右边
begin{gathered} => \begin{gathered} #{a} \\ #{b+c} \end{gathered} // 多行居中
begin{align*} => \begin{align*} #{a} &= #{b} \\ &= #{c} \end{align*} // 多行对齐，单独成块
begin{gather*} => \begin{gather*} #{a} \\ #{b+c} \end{gather*} // 多行居中，单独成块
begin{split} => \begin{split} #{a} &= #{b} \\ &= #{c} \end{split} // 一个编号的多行对齐
@ 矩阵与表格
begin{pmatrix} => \begin{pmatrix} #{a} & #{b} \\ #{c} & #{d} \end{pmatrix} // 圆括号矩阵
begin{bmatrix} => \begin{bmatrix} #{a} & #{b} \\ #{c} & #{d} \end{bmatrix} // 方括号矩阵
begin{Bmatrix} => \begin{Bmatrix} #{a} & #{b} \\ #{c} & #{d} \end{Bmatrix} // 花括号矩阵
begin{vmatrix} => \begin{vmatrix} #{a} & #{b} \\ #{c} & #{d} \end{vmatrix} // 行列式
begin{Vmatrix} => \begin{Vmatrix} #{a} & #{b} \\ #{c} & #{d} \end{Vmatrix} // 双竖线矩阵
begin{matrix} => \begin{matrix} #{a} & #{b} \\ #{c} & #{d} \end{matrix} // 没有括号的矩阵
begin{smallmatrix} => \begin{smallmatrix} #{a} & #{b} \\ #{c} & #{d} \end{smallmatrix} // 行内小矩阵
begin{array} => \begin{array}{#{c|c}} #{a} & #{b} \\ #{c} & #{d} \end{array} // 表格：c l r 是对齐，| 是竖线
@ 其他环境 rare
begin{dcases} => \begin{dcases} \frac{a}{b} \\[4pt] #{c} \end{dcases} // 分情况，里面按块级大小
begin{drcases} => \begin{drcases} \frac{a}{b} \\[4pt] #{c} \end{drcases} // 同上，花括号在右边
begin{align} => \begin{align} #{a} &= #{b} \end{align} // 多行对齐，每行自动编号
begin{gather} => \begin{gather} #{a} \end{gather} // 多行居中，每行自动编号
begin{equation} => \begin{equation} #{a=b} \end{equation} // 单个公式，自动编号
begin{equation*} => \begin{equation*} #{a=b} \end{equation*} // 单个公式，不编号
begin{alignat} => \begin{alignat}{2} #{a} &= #{b} &\quad #{c} &= #{d} \end{alignat} // 多处对齐，自动编号
begin{alignat*} => \begin{alignat*}{2} #{a} &= #{b} &\quad #{c} &= #{d} \end{alignat*} // 多处对齐，不编号
begin{alignedat} => \begin{alignedat}{2} #{a} &= #{b} &\quad #{c} &= #{d} \end{alignedat} // 多处对齐，放在公式里面
begin{darray} => \begin{darray}{#{cc}} \frac{a}{b} & #{c} \end{darray} // 表格，里面按块级大小
begin{subarray} => \begin{subarray}{l} #{i<n} \\ #{j<m} \end{subarray} // 多行下标，可选对齐 :: \sum_{\begin{subarray}{l} i<n \\ j<m \end{subarray}}
begin{matrix*} => \begin{matrix*}[#{r}] #{-1} \\ #{2} \end{matrix*} // 矩阵，可选每列对齐
begin{pmatrix*} => \begin{pmatrix*}[#{r}] #{-1} \\ #{2} \end{pmatrix*} // 圆括号矩阵，可选对齐
begin{bmatrix*} => \begin{bmatrix*}[#{r}] #{-1} \\ #{2} \end{bmatrix*} // 方括号矩阵，可选对齐
begin{Bmatrix*} => \begin{Bmatrix*}[#{r}] #{-1} \\ #{2} \end{Bmatrix*} // 花括号矩阵，可选对齐
begin{vmatrix*} => \begin{vmatrix*}[#{r}] #{-1} \\ #{2} \end{vmatrix*} // 行列式，可选对齐
begin{Vmatrix*} => \begin{Vmatrix*}[#{r}] #{-1} \\ #{2} \end{Vmatrix*} // 双竖线矩阵，可选对齐
arraystretch => \def\arraystretch{#{1.5}} // 行距倍数，写在矩阵、表格前面 :: \def\arraystretch{1.8}\begin{matrix}a\\b\end{matrix}
begin{CD} => \begin{CD} #{A} @>#{f}>> #{B} \\ @V#{g}VV @VV#{h}V \\ #{C} @>>#{k}> #{D} \end{CD} // 交换图
@@ 字体与文字
@ 公式字体
mathbb => \mathbb{#{R}} // 黑板体（大写）
mathbf => \mathbf{#{A}} // 粗体，直立
boldsymbol => \boldsymbol{#{\beta}} // 粗体，保持斜体，希腊字母也能用
mathrm => \mathrm{#{Abc}} // 正体
mathit => \mathit{#{Abc}} // 斜体，按单词排
mathcal => \mathcal{#{ABF}} // 花体
mathscr => \mathscr{#{ABF}} // 手写体
mathfrak => \mathfrak{#{ABg}} // 哥特体
mathsf => \mathsf{#{Abc}} // 无衬线
mathtt => \mathtt{#{Abc}} // 等宽
@ 公式里的文字
text => \text{#{文字}} // 公式里的文字，中文放这里
textbf => \textbf{#{abc}} // 粗体文字
textit => \textit{#{abc}} // 斜体文字
textrm => \textrm{#{abc}} // 正体文字
textsf => \textsf{#{abc}} // 无衬线文字
texttt => \texttt{#{abc}} // 等宽文字
@ 颜色
textcolor => \textcolor{#{red}}{#{x+y}} // 这一部分变色
color => \color{#{blue}} #{x+y} // 从这里往后都变色
colorbox => \colorbox{#{yellow}}{$#{x}$} // 底色，里面默认是文字
fcolorbox => \fcolorbox{#{red}}{#{yellow}}{$#{x}$} // 边框色和底色，里面默认是文字
@ 其他字体 rare
Bbb => \Bbb{#{R}} // 同 \mathbb
bold => \bold{#{A}} // 同 \mathbf
bm => \bm{#{\beta}} // 同 \boldsymbol
pmb => \pmb{#{\beta}} // 重影粗体
frak => \frak{#{ABg}} // 同 \mathfrak
mathnormal => \mathnormal{#{Abc}} // 默认的公式斜体
mathsfit => \mathsfit{#{Abc}} // 无衬线斜体
textnormal => \textnormal{#{abc}} // 普通文字
textmd => \textmd{#{abc}} // 中等粗细文字
textup => \textup{#{abc}} // 直立文字
emph => \emph{#{abc}} // 强调文字
hbox => \hbox{#{abc}} // 文字
verb => \verb|\frac| // 原样显示代码
@ 字号（从这里往后都变）
tiny 最小 :: \tiny x+y
sixptsize 比最小大一点 :: \sixptsize x+y
scriptsize 下标大小 :: \scriptsize x+y
footnotesize 更小 :: \footnotesize x+y
small 小 :: \small x+y
normalsize 正常 :: \normalsize x+y
large 大 :: \large x+y
Large 更大 :: \Large x+y
LARGE 特大 :: \LARGE x+y
huge 巨大 :: \huge x+y
Huge 最大 :: \Huge x+y
@ 字体（从这里往后都变，旧写法） rare
rm 正体 :: \rm Abx
bf 粗体 :: \bf Abx
it 斜体 :: \it Abx
sf 无衬线 :: \sf Abx
tt 等宽 :: \tt Abx
cal 花体 :: \cal ABF
@@ 空格与排版
@ 空格
, 小空格（积分的 dx 前） :: a\,b
: 中空格 :: a\:b
; 大空格 :: a\;b
! 缩回小空格 :: a\!b
quad 一个字宽 :: a\quad b
qquad 两个字宽 :: a\qquad b
enspace 半个字宽 :: a\enspace b
> 中空格，同 \: :: a\>b
thinspace 小空格，同 \, :: a\thinspace b
medspace 中空格，同 \: :: a\medspace b
thickspace 大空格，同 \; :: a\thickspace b
negthinspace 缩回小空格，同 \! :: a\negthinspace b
negmedspace 缩回中空格 :: a\negmedspace b
negthickspace 缩回大空格 :: a\negthickspace b
enskip 半个字宽，同 \enspace :: a\enskip b
space 普通空格 :: a\space b
nobreakspace 不断行的空格 :: a\nobreakspace b
@ 大小与上下限
displaystyle 按块级公式的大小 :: \displaystyle\sum_{i=1}^{n}
textstyle 按行内公式的大小 :: \textstyle\sum_{i=1}^{n}
scriptstyle 按上下标的大小 :: \scriptstyle\sum_{i=1}^{n}
scriptscriptstyle 按二级上下标的大小 :: \scriptscriptstyle\sum_{i=1}^{n}
limits 上下限放在正上下方 :: \int\limits_a^b
nolimits 上下限放在右侧 :: \sum\nolimits_{i=1}^{n}
not 给后面的符号加否定斜线 :: \not\to
@ 换行、编号与对齐
\ 换行（矩阵、多行公式里） :: \begin{matrix}a\\b\end{matrix}
newline 换行 :: \begin{matrix}a\\b\end{matrix}
cr 换行，同 \\ :: \begin{matrix}a\cr b\end{matrix}
hline 表格横线 :: \begin{array}{c}a\\\hline b\end{array}
hdashline 表格虚线 :: \begin{array}{c}a\\\hdashline b\end{array}
nonumber 这一行不编号（align 里） :: -
notag 这一行不编号，同 \nonumber :: -
nobreak 这里不断行 :: -
allowbreak 这里可以断行 :: -
mathstrut 撑出一个括号的高度 :: \sqrt{\mathstrut a}\sqrt{\mathstrut y}
relax 什么也不做 :: -
@ 占位
phantom => \phantom{#{x}} // 占同样大的空，不显示 :: a\phantom{xx}b
hspace => \hspace{#{1em}} // 指定宽度的空格 :: a\hspace{1em}b
tag => \tag{#{x}} // 公式编号（块级公式里） :: a=b \tag{1}
tag* => \tag*{#{x}} // 编号不带括号 :: a=b \tag*{甲}
@ 其他占位与位置 rare
hspace* => \hspace*{#{1em}} // 同 \hspace :: a\hspace*{1em}b
kern => \kern{#{1em}} // 指定宽度的空格 :: a\kern{1em}b
mkern => \mkern{#{18mu}} // 按 mu 计的空格（18mu = 1em） :: a\mkern{18mu}b
hskip => \hskip{#{1em}} // 指定宽度的空格 :: a\hskip{1em}b
mskip => \mskip{#{18mu}} // 按 mu 计的空格 :: a\mskip{18mu}b
hphantom => \hphantom{#{x}} // 只占宽度 :: a\hphantom{xx}b
vphantom => \vphantom{#{x}} // 只占高度 :: \sqrt{\vphantom{\int} a}
smash => \smash[b]{#{y}} // 不计高度或深度（[t] 或 [b] 只管一边） :: \sqrt{\smash[b]{y}}
mathllap => \mathllap{#{x}} // 向左伸出，不占宽度 :: =\mathllap{/\,}
mathrlap => \mathrlap{#{x}} // 向右伸出，不占宽度 :: \mathrlap{\,/}{=}
mathclap => \mathclap{#{x}} // 向两边伸出，不占宽度 :: \sum_{\mathclap{1\le i\le n}} x_i
llap => \llap{#{x}} // 向左伸出，里面是文字 :: {=}\llap{/}
rlap => \rlap{#{x}} // 向右伸出，里面是文字 :: \rlap{/}{=}
clap => \clap{#{x}} // 向两边伸出，里面是文字 :: \sum_{\clap{$1\le i\le n$}} x_i
raisebox => \raisebox{#{0.5em}}{$#{b}$} // 抬高或降低 :: a\raisebox{0.5em}{$b$}
vcenter => \vcenter{#{x}} // 竖直居中 :: a\vcenter{\frac{b}{c}}
rule => \rule[#{0pt}]{#{2em}}{#{1pt}} // 实心矩形：抬高、宽、高
reflectbox => \reflectbox{#{R}} // 左右翻转文字
mathreflectbox => \mathreflectbox{#{R}} // 左右翻转公式
@@ 其他符号
@ 常用
infty ∞ 无穷
varnothing ∅ 空集
emptyset ∅ 空集
angle ∠ 角
measuredangle ∡ 测量角
sphericalangle ∢ 球面角
triangle △ 三角形
square □ 方块
Box □ 方块、证毕
blacksquare ■ 黑方块、证毕
checkmark ✓ 对勾
prime ′ 撇 :: f^{\prime}
degree ° 度 :: 90\degree
ldots … 省略号（底部）
cdots ⋯ 省略号（居中）
vdots ⋮ 竖省略号
ddots ⋱ 斜省略号
dots … 省略号（自动选高低）
copyright © 版权
@ 其他 rare
complement ∁ 补集
surd √ 根号符号
flat ♭ 降号、拉平
natural ♮ 还原号
sharp ♯ 升号
lozenge ◊ 菱形
blacklozenge ⧫ 黑菱形
Diamond ◊ 菱形（模态逻辑的「可能」）
bigstar ★ 黑五角星
vartriangle △ 三角形（另一种）
triangledown ▽ 倒三角形
blacktriangle ▲ 黑三角形
blacktriangledown ▼ 黑倒三角形
diagup ╱ 斜线（上）
diagdown ╲ 斜线（下）
backprime ‵ 反撇
clubsuit ♣ 梅花
diamondsuit ♢ 方块
heartsuit ♡ 红心
spadesuit ♠ 黑桃
circledS Ⓢ 圈 S
circledR ® 圈 R
maltese ✠ 马耳他十字
pounds £ 英镑
mathsterling £ 英镑，同 \pounds
yen ¥ 日元
S § 章节号
P ¶ 段落号
dotsc 逗号之间的省略号
dotsb 运算符之间的省略号
dotsm 连乘的省略号
dotsi 积分之间的省略号
dotso 其他省略号
mathellipsis … 省略号，同 \ldots
varvdots ⋮ 竖省略号（不留间距）
ldotp . 底部的点（标点）
cdotp ⋅ 居中的点（标点）
TeX TeX 标志
LaTeX LaTeX 标志
KaTeX KaTeX 标志
@@ 文字里的特殊字符
@ 转义
# 井号
$ 美元号
% 百分号
& 与号
_ 下划线
@ 重音（写在 \text{} 里） rare
' 锐音符 :: \text{\'{e}}
\` 钝音符 :: \text{\`{e}}
^ 抑扬符 :: \text{\^{e}}
~ 波浪 :: \text{\~{n}}
= 长音符 :: \text{\={a}}
. 上点 :: \text{\.{z}}
" 分音符 :: \text{\"{o}}
u 短音符 :: \text{\u{a}}
v 抑扬符（倒） :: \text{\v{c}}
r 小圆圈 :: \text{\r{a}}
H 双锐音符 :: \text{\H{o}}
c 软音符 :: \text{\c{c}}
textcircled 圈住一个字 :: \text{\textcircled{a}}
@ 外文字母（写在 \text{} 里） rare
i 没有点的 i :: \text{\i}
j 没有点的 j :: \text{\j}
ss 德语 ß :: \text{\ss}
ae 拉丁字母 æ :: \text{\ae}
AE 拉丁字母 Æ :: \text{\AE}
oe 拉丁字母 œ :: \text{\oe}
OE 拉丁字母 Œ :: \text{\OE}
o 拉丁字母 ø :: \text{\o}
O 拉丁字母 Ø :: \text{\O}
aa 拉丁字母 å :: \text{\aa}
AA 拉丁字母 Å :: \text{\AA}
@ 文字符号 rare
textdollar 美元号 :: \text{\textdollar}
textunderscore 下划线 :: \text{\textunderscore}
textbackslash 反斜杠 :: \text{\textbackslash}
textbar 竖线 :: \text{\textbar}
textbardbl 双竖线 :: \text{\textbardbl}
textbraceleft 左花括号 :: \text{\textbraceleft}
textbraceright 右花括号 :: \text{\textbraceright}
textless 小于号 :: \text{\textless}
textgreater 大于号 :: \text{\textgreater}
textasciitilde 波浪号 :: \text{\textasciitilde}
textasciicircum 脱字符 :: \text{\textasciicircum}
textquoteleft 左单引号 :: \text{\textquoteleft}
textquoteright 右单引号 :: \text{\textquoteright}
textquotedblleft 左双引号 :: \text{\textquotedblleft}
textquotedblright 右双引号 :: \text{\textquotedblright}
lq 左单引号 :: \text{\lq}
rq 右单引号 :: \text{\rq}
textendash 短破折号 :: \text{\textendash}
textemdash 长破折号 :: \text{\textemdash}
textellipsis 省略号 :: \text{\textellipsis}
textdegree 度 :: \text{\textdegree}
textdagger 剑号 :: \text{\textdagger}
textdaggerdbl 双剑号 :: \text{\textdaggerdbl}
textsterling 英镑 :: \text{\textsterling}
textregistered 注册商标 :: \text{\textregistered}
textcopyright 版权 :: \text{\textcopyright}
@@ 自定义命令
@ 只在这一条公式里有效 rare
newcommand => \newcommand{\foo}[1]{#1^2} // 定义新命令，重名会报错 :: \newcommand{\foo}[1]{#1^2} \foo{x}
renewcommand => \renewcommand{\foo}{x} // 重新定义已有的命令 :: \def\foo{y}\renewcommand{\foo}{x} \foo
providecommand => \providecommand{\foo}{x} // 没有才定义 :: \providecommand{\foo}{x} \foo
def => \def\foo#1{#1^2} // TeX 原始的定义 :: \def\foo#1{#1^2} \foo{x}
gdef => \gdef\foo{x} // 全局定义 :: \gdef\foo{x} \foo
edef => \edef\foo{x} // 定义时就展开 :: \edef\foo{x} \foo
xdef => \xdef\foo{x} // 全局，定义时就展开 :: \xdef\foo{x} \foo
let => \let\foo=\alpha // 给命令起别名 :: \let\foo=\alpha \foo
futurelet => \futurelet\foo\relax x // 预看后一个记号
global => \global\def\foo{x} // 让后面的定义全局有效 :: \global\def\foo{x} \foo
long => \long\def\foo{x} // 同 \def :: \long\def\foo{x} \foo
char => \char"41 // 按字符编码（十六进制）输入
@@ 别名
@ 同一个符号的其他名字 rare
darr 同 \downarrow
dArr 同 \Downarrow
Darr 同 \Downarrow
lang 同 \langle
rang 同 \rangle
uarr 同 \uparrow
uArr 同 \Uparrow
Uarr 同 \Uparrow
N 同 \mathbb{N}
R 同 \mathbb{R}
Z 同 \mathbb{Z}
alef 同 \aleph
alefsym 同 \aleph
Alpha 同 \mathrm{A}
Beta 同 \mathrm{B}
bull 同 \bullet
Chi 同 \mathrm{X}
clubs 同 \clubsuit
cnums 同 \mathbb{C}
Complex 同 \mathbb{C}
Dagger 同 \ddagger
diamonds 同 \diamondsuit
empty 同 \emptyset
Epsilon 同 \mathrm{E}
Eta 同 \mathrm{H}
exist 同 \exists
harr 同 \leftrightarrow
hArr 同 \Leftrightarrow
Harr 同 \Leftrightarrow
hearts 同 \heartsuit
image 同 \Im
infin 同 \infty
Iota 同 \mathrm{I}
isin 同 \in
Kappa 同 \mathrm{K}
larr 同 \leftarrow
lArr 同 \Leftarrow
Larr 同 \Leftarrow
lrarr 同 \leftrightarrow
lrArr 同 \Leftrightarrow
Lrarr 同 \Leftrightarrow
Mu 同 \mathrm{M}
natnums 同 \mathbb{N}
Nu 同 \mathrm{N}
Omicron 同 \mathrm{O}
plusmn 同 \pm
rarr 同 \rightarrow
rArr 同 \Rightarrow
Rarr 同 \Rightarrow
real 同 \Re
reals 同 \mathbb{R}
Reals 同 \mathbb{R}
Rho 同 \mathrm{P}
sdot 同 \cdot
sect 同 \S
spades 同 \spadesuit
sub 同 \subset
sube 同 \subseteq
supe 同 \supseteq
Tau 同 \mathrm{T}
thetasym 同 \vartheta
weierp 同 \wp
Zeta 同 \mathrm{Z}
`;

const HAN = /\p{Script=Han}/u;

function parseLine(line) {
  let [, body, sample = ""] = line.match(/^(.*?)(?: :: (.*))?$/);
  let name, char = "", detail, tpl;
  const at = body.indexOf(" => ");
  if (at > 0) {
    name = body.slice(0, at);
    [tpl, detail = ""] = body.slice(at + 4).split(" // ");
  } else {
    const words = body.split(" ");
    name = words.shift();
    if (words.length && [...words[0]].length === 1 && !HAN.test(words[0])) char = words.shift();
    detail = words.join(" ");
    tpl = "";
  }
  if (/^\\./.test(name)) name = name.slice(1);   // 反引号在模板字符串里只能写成 \`
  const code = tpl ? tpl.replace(/#\{([^{}]*)\}/g, "$1") : "\\" + name;
  return { name, char, detail, tpl, code, sample: sample === "-" ? "" : sample || code };
}

// [{ title, groups: [{ title, rare, items: [{ name, char, detail, tpl, code, sample }] }] }]
export function parseCatalog(source) {
  const sections = [];
  for (const line of source.split("\n")) {
    if (!line.trim()) continue;
    if (line.startsWith("@@ ")) sections.push({ title: line.slice(3), groups: [] });
    else if (line.startsWith("@ ")) {
      const [, title, rare] = line.match(/^@ (.*?)( rare)?$/);
      sections.at(-1).groups.push({ title, rare: !!rare, items: [] });
    } else sections.at(-1).groups.at(-1).items.push(parseLine(line));
  }
  return sections;
}

export const CATALOG = parseCatalog(SOURCE);
export const CATALOG_ITEMS = CATALOG.flatMap(s => s.groups.flatMap(g => g.items));

// 编辑器补全里补上的命令：常用表（known，命令名的集合）里没有的
//   不补：只能写在 \text{} 里的符号、只是换个名字的命令（说明里写着「同 \xxx」）
export function extraCompletions(known) {
  return CATALOG.flatMap(s => s.groups.flatMap(g => g.items.map(it => ({ it, rare: g.rare }))))
    .filter(({ it }) => /^[A-Za-z]/.test(it.name) && !known.has(it.name) && !it.sample.startsWith("\\text{\\") && !it.detail.includes("同 \\"))
    .map(({ it, rare }) => ({ label: "\\" + it.name, detail: it.char || it.detail, rare, tpl: it.tpl.startsWith("\\") ? it.tpl : "" }));
}
