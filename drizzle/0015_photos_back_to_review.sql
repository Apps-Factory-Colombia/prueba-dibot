UPDATE `user_photos` SET `approved` = 0 WHERE `user_id` IN (SELECT `id` FROM `users` WHERE `is_test_account` = 0);
