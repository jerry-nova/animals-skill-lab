-- Authentication > Users の User UID に置換。表示名と照合して一度だけ実行。
do $$
declare
 j uuid := 'JERRY_USER_UID';
 t uuid := 'TIFFANY_USER_UID';
begin
 insert into public.profiles(id,name,role) values (j,'Jerry','admin'),(t,'Tiffany','student');
 insert into public.pairs(coach,coach_role,student) values (j,'admin',t);
end $$;
