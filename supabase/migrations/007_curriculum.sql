-- V1.2 (006) 適用後。1〜60 は必修、61〜89 は番外編、NULL は独自項目。
begin;
do $$
begin
  if to_regprocedure('lab_private.guard_skill_level()') is null then
    raise exception '006_skill_levels.sql の最新版を先に適用してください';
  end if;
end $$;
lock table public.skills in access exclusive mode;
alter table public.skills
  add column if not exists curriculum_no smallint unique check (curriculum_no between 1 and 89),
  add column if not exists label_ja text;

-- 同名の独自項目を上書きしない。名前の一意性は固定・独自の各範囲で維持。
create unique index if not exists skills_custom_name on public.skills(name) where curriculum_no is null;
create unique index if not exists skills_fixed_name on public.skills(name) where curriculum_no is not null;
alter table public.skills drop constraint if exists skills_name_key;

create temporary table lab_seed (
  n smallint primary key, title text unique not null, label text not null,
  detail text not null, old_position int unique
) on commit drop;
insert into lab_seed values
  (1, 'BPM UNDERSTANDING', 'BPMの理解', '1分間の拍数を把握し、テンポの違いを聴き分ける', null),
  (2, 'BEAT COUNT', '拍のカウント', '曲を聴きながら一定の速さで4拍を数える', null),
  (3, 'BAR COUNT', '小節のカウント', '4拍を1小節として小節の頭を捉える', null),
  (4, 'PHRASE COUNT', 'フレーズのカウント', '8小節や16小節のまとまりと区切りを予測する', null),
  (5, 'TRACK STRUCTURE', '楽曲構成の理解', 'イントロ、ブレイク、ドロップ、アウトロを聴き分ける', null),
  (6, 'CUE POINT', 'CUEポイント設定', '再生を始めたい拍に正確にキューを設定する', 7),
  (7, 'HEADPHONE MONITOR', 'ヘッドホンモニター', 'フロアの音と次の曲を聴き比べて準備する', null),
  (8, 'BPM MATCH', 'BPM合わせ', 'テンポフェーダーで2曲のBPMを合わせる', 1),
  (9, 'BEAT MATCH', '拍合わせ', '拍のずれを聴き取りジョグで修正する', 2),
  (10, 'PHRASE MATCH', 'フレーズ合わせ', '2曲のフレーズの頭を合わせて再生する', 3),
  (11, 'GAIN CONTROL', '音量調整', '入力ゲインで曲ごとの音量差をそろえる', 4),
  (12, 'FADER CONTROL', 'フェーダー操作', '音の重なりに合わせてフェーダーを滑らかに動かす', 6),
  (13, 'EQ UNDERSTANDING', 'EQの理解', '低域、中域、高域の役割を聴き分ける', null),
  (14, 'EQ MIX', 'EQミックス', '帯域の重なりを整理して2曲を自然につなぐ', 5),
  (15, 'LEVEL MANAGEMENT', 'レベル管理', 'メーターを確認し、歪みを避けて出力を保つ', null),
  (16, 'INTRO / OUTRO MIX', 'イントロ・アウトロミックス', '前曲の終わりに次曲の導入を重ねる', null),
  (17, 'LONG MIX', 'ロングミックス（16〜32小節）', '16〜32小節にわたり拍と音量を保ってつなぐ', 8),
  (18, 'SHORT MIX', 'ショートミックス（4〜8小節）', '4〜8小節の中で主役の曲を切り替える', 9),
  (19, 'QUICK MIX', 'クイックミックス', '短い間隔で複数曲を連続して切り替える', 10),
  (20, 'CONTINUOUS MIX', '連続ミックス', '曲間に空白を作らず流れを保ってつなぎ続ける', null),
  (21, 'HARD CUT', 'ハードカット', '狙った拍で次の曲へ瞬時に切り替える', null),
  (22, 'DROP CHANGE', 'ドロップ切り替え', 'ビルドアップから別の曲のドロップへ移る', null),
  (23, 'BREAKDOWN MIX', 'ブレイクダウンミックス', '音数の少ない区間を利用して曲をつなぐ', null),
  (24, 'BASS SWAP', 'ベース入れ替え', '低音が重ならないようベースを交換する', null),
  (25, 'FILTER MIX', 'フィルターミックス', 'フィルターで帯域を変えながら次の曲へ移る', null),
  (26, 'HOT CUE MIX', 'ホットキューミックス', '登録した再生位置を拍に合わせて呼び出す', null),
  (27, 'LOOP MIX', 'ループミックス', 'ループで尺を整え次のフレーズへつなぐ', null),
  (28, 'BEAT JUMP', 'ビートジャンプ', '指定した拍数を移動して展開の位置を合わせる', null),
  (29, 'LOOP ROLL', 'ループロール', '短い反復の後に元の進行へ正確に戻す', null),
  (30, 'CUE JUGGLING', 'キュージャグリング', '複数のキューを組み合わせリズムを作る', null),
  (31, 'FX CONTROL', 'エフェクト操作', '拍数と効果量を調整し原音とのバランスを取る', null),
  (32, 'ECHO OUT', 'エコーアウト', '残響を残しながら前の曲を抜く', null),
  (33, 'REVERB TRANSITION', 'リバーブ転換', '空間の広がりを使って場面を切り替える', null),
  (34, 'DELAY MIX', 'ディレイミックス', '遅延音をテンポに同期させて曲をつなぐ', null),
  (35, 'FX COMBINATION', '複合エフェクト', '複数の効果を順序と音量に注意して組み合わせる', null),
  (36, 'KEY UNDERSTANDING', 'キーの理解', '楽曲の調性と相性を耳とキー表示で確認する', null),
  (37, 'HARMONIC MIX', 'ハーモニックミックス', '調和するキーの曲を選び旋律を重ねる', null),
  (38, 'VOCAL CONTROL', 'ボーカルの整理', '歌や声の重なりを避けて主旋律を引き立てる', null),
  (39, 'BPM TRANSITION', 'テンポ転換', 'テンポ差の大きな曲同士を自然につなぐ', null),
  (40, 'GENRE TRANSITION', 'ジャンル転換', '共通する音やリズムを使ってジャンルを移る', null),
  (41, 'LIVE MASHUP', '即興マッシュアップ', '異なる曲の旋律と伴奏をその場で組み合わせる', null),
  (42, 'DOUBLE DROP', 'ダブルドロップ', '2曲のドロップを同時に鳴らし帯域を整理する', null),
  (43, 'ACAPELLA MIX', 'アカペラミックス', '歌声だけの素材を伴奏の調と拍に合わせる', null),
  (44, 'LIVE EDIT', 'ライブエディット', 'キューやループを使い演奏中に曲の構成を変える', null),
  (45, 'MULTI DECK MIX', 'マルチデッキミックス', '3台以上のデッキの役割と音量を管理する', null),
  (46, 'BEAT JUGGLING', 'ビートジャグリング', '同じフレーズを交互に操って新しいビートを作る', null),
  (47, 'RHYTHM TRANSITION', 'リズム転換', '異なるビートの間で拍の流れを保って移る', null),
  (48, 'LIVE REMIX', 'ライブリミックス', '複数の音素材を即興で再構成する', null),
  (49, 'ADVANCED LOOPING', '応用ループ操作', '長さの異なるループを重ねて展開を作る', null),
  (50, 'CREATIVE FX', '創造的エフェクト', '効果音を演奏の一部として独自の響きを作る', null),
  (51, 'TRACK SELECTION', '選曲', '時間帯と客層に合う曲を選ぶ', null),
  (52, 'ENERGY CONTROL', '熱量の調整', '曲の強弱と密度を使って盛り上がりを調整する', null),
  (53, 'SET STRUCTURE', 'セット構成', '持ち時間に合わせて導入から終盤までを設計する', null),
  (54, 'STORYTELLING', '物語性のある選曲', 'テーマを持たせて曲順に一貫性を作る', null),
  (55, 'PEAK TIME CONTROL', 'ピークタイム管理', '最高潮のタイミングとその後の展開を調整する', null),
  (56, 'CROWD READING', 'フロアの観察', '観客の反応を読み次の選曲に反映する', null),
  (57, 'FREESTYLE MIX', '即興ミックス', '予定外の選曲でも流れを崩さず演奏する', null),
  (58, 'TROUBLE RECOVERY', 'トラブル復帰', '音切れや操作ミスから落ち着いて演奏を立て直す', null),
  (59, 'SOUND MANAGEMENT', '会場音響の管理', '会場の響きを確認し全体の音量と音質を整える', null),
  (60, 'ORIGINALITY', '独自性の表現', '選曲と技法に自分らしい一貫した表現を持たせる', null),
  (61, 'BABY SCRATCH', 'ベビースクラッチ', '音を出したまま前後に動かし基本の往復音を作る', null),
  (62, 'FORWARD SCRATCH', 'フォワードスクラッチ', '前進時だけ音を出し戻すときに音を切る', null),
  (63, 'BACKWARD SCRATCH', 'バックワードスクラッチ', '戻す動きだけを鳴らして逆再生音を刻む', null),
  (64, 'CHIRP SCRATCH', 'チャープスクラッチ', '往復の切り返しで音を短く切る', null),
  (65, 'TRANSFORMER SCRATCH', 'トランスフォーマースクラッチ', 'フェーダーの開閉で連続音を細かく刻む', null),
  (66, 'FLARE SCRATCH', 'フレアスクラッチ', '音が出ている状態から瞬間的に音を分割する', null),
  (67, 'CRAB SCRATCH', 'クラブスクラッチ', '複数の指で順番にフェーダーを弾き連続音を作る', null),
  (68, 'COMBINATION SCRATCH', '複合スクラッチ', '複数のスクラッチを一続きのフレーズにする', null),
  (69, 'BACKSPIN', 'バックスピン', '逆回転音を使って場面を切り替える', null),
  (70, 'BACKSPINNING', '連続バックスピン', '左右のデッキを交互に巻き戻して同じ区間を繰り返す', null),
  (71, 'BODY TRICKS', 'ボディトリック', '身体の動きを取り入れながら正確に操作する', null),
  (72, 'DRUM SCRATCH', 'ドラムスクラッチ', '打楽器の音を使ってビートを刻む', null),
  (73, 'TONE PLAY', 'トーンプレイ', '高さの異なる音を並べて旋律を演奏する', null),
  (74, 'DJ ROUTINE', 'DJルーティン', '複数の技を構成し決めた尺で披露する', null),
  (75, 'STEMS CONTROL', 'ステム操作', '楽曲の各パートを独立して出し入れする', null),
  (76, 'VOCAL ISOLATION', 'ボーカル抽出', '歌声だけを取り出し別の伴奏と合わせる', null),
  (77, 'INSTRUMENTAL MIX', '伴奏ミックス', 'ボーカルを除いた伴奏同士を重ねる', null),
  (78, 'DRUM SWAP', 'ドラム入れ替え', '旋律を残しながら別の曲のドラムへ切り替える', null),
  (79, 'LIVE STEMS MASHUP', '即興ステムマッシュアップ', '複数曲から選んだパートをその場で再構成する', null),
  (80, 'SAMPLER PLAY', 'サンプラー演奏', '短い音素材を拍に合わせて鳴らす', null),
  (81, 'FINGER DRUMMING', 'フィンガードラミング', '指でパッドを叩いてビートを演奏する', null),
  (82, 'DRUM MACHINE', 'ドラムマシン操作', 'リズムパターンを作り再生中の曲と同期する', null),
  (83, 'LIVE SEQUENCING', 'ライブシーケンス', '演奏中に音の並びを打ち込み変化させる', null),
  (84, 'EXTERNAL FX', '外部エフェクト', '外部機器の入出力を調整し効果を加える', null),
  (85, 'SHOW INTRO', 'ショー導入', '開演を印象付ける導入を構成する', null),
  (86, 'SOUND DESIGN', 'サウンドデザイン', '演出に合う音色や効果音を作る', null),
  (87, 'MICROPHONE CONTROL', 'マイク操作', '声と音楽の音量を整え明瞭に伝える', null),
  (88, 'LIGHTING SYNC', '照明同期', '楽曲の展開と照明の変化を合わせる', null),
  (89, 'SHOW FINALE', 'ショーフィナーレ', '余韻と締めのタイミングを設計して演奏を終える', null);

-- 001 の標準項目を元の位置で識別。編集画面で改名された場合も同じ ID を使う。
do $$
begin
  if not exists(select from public.skills where curriculum_no is not null) then
    if exists(select from lab_seed b left join public.skills s on s.position=b.old_position
              where b.old_position is not null group by b.n having count(s.id)<>1) then
      raise exception '標準スキルの位置 1〜10 を一意に特定できません。既存 ID を確認してください。';
    end if;
    update public.skills s set curriculum_no=b.n, position=b.n, name=b.title,
      label_ja=b.label, description=b.detail, level=1
    from lab_seed b where s.position=b.old_position;
  end if;
end $$;

insert into public.skills(curriculum_no,position,name,label_ja,description,level)
select n,n,title,label,detail,least(3,1+(n-1)/20)
from lab_seed where not exists(select from public.skills where curriculum_no=n);

do $$
begin
  if (select count(*) from public.skills s join lab_seed b on s.curriculum_no=b.n
      where s.name=b.title and s.label_ja=b.label and s.description=b.detail
        and s.level=least(3,1+(b.n-1)/20))<>89 then
    raise exception '固定カリキュラムが一致しません';
  end if;
end $$;

-- 既存 RLS と併用し、管理者にも固定番号の割当・変更を許可しない。
revoke insert, update, delete on public.skills from authenticated;
grant insert(position,name,description,parent,level),update(name,description,parent,level)
 on public.skills to authenticated;
drop policy if exists lab_custom_only on public.skills;
create policy lab_custom_only on public.skills as restrictive for update to authenticated
 using (curriculum_no is null) with check (curriculum_no is null);

-- 006 の評価・対象追加トリガーと課題編集 RPC が共通で呼ぶ。
-- 独自項目は各級の先頭ステージと連動するが、必修数には含めない。
create or replace function lab_private.skill_open(team uuid, target uuid)
returns boolean language sql stable set search_path='' as $$
  with required as (
    select case when curriculum_no is null then (level-1)*20
                when curriculum_no>60 then 60
                else ((curriculum_no-1)/5)*5 end as last_no
    from public.skills where id=target
  )
  select exists (
    select from required r join public.pairs p on p.id=team
    where not exists (
      select from generate_series(1,r.last_no) as slots(n)
      left join public.skills s on s.curriculum_no=slots.n
      where (select score from public.ratings a
        where a.pair_id=p.id and a.author=p.coach and a.skill=s.id
        order by a.created_at desc,a.id asc limit 1) is distinct from 3
    )
  )
$$;
commit;
