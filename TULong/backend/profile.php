<?php
declare(strict_types=1);

function profilePhoto(PDO $db, int $id): ?string {
    $stmt = $db->prepare('SELECT photo FROM profile_photos WHERE user_id=?');
    $stmt->execute([$id]);
    $photo = $stmt->fetchColumn();
    return $photo === false ? null : base64_encode($photo);
}

function serveOriginal(PDO $db, int $id): void {
    $stmt = $db->prepare('SELECT image_data FROM profile_photo_chunks WHERE user_id=? ORDER BY part');
    $stmt->execute([$id]);
    $bytes = implode('', $stmt->fetchAll(PDO::FETCH_COLUMN));
    if ($bytes === '') authRespond(404, ['error'=>'No original saved.']);
    $info = getimagesizefromstring($bytes);
    header('Content-Type: '.$info['mime']);
    header("Content-Security-Policy: default-src 'none'; sandbox");
    header('Cross-Origin-Resource-Policy: same-origin');
    echo $bytes;
    exit;
}

function uploadedOriginal(): string {
    $file = $_FILES['original'] ?? [];
    if (($file['error'] ?? null) !== UPLOAD_ERR_OK || $file['size'] > 5*1024*1024 ||
        !is_uploaded_file($file['tmp_name'])) {
        throw new AuthInputError('Choose an image up to 5 MB and try again.');
    }
    $bytes = file_get_contents($file['tmp_name']);
    $info = $bytes ? @getimagesizefromstring($bytes) : false;
    if (!$info || !in_array($info[2], [IMAGETYPE_JPEG,IMAGETYPE_PNG,IMAGETYPE_WEBP], true)) {
        throw new AuthInputError('Choose a JPG, PNG or WebP image.');
    }
    return $bytes;
}

function updateProfile(PDO $db, array $request): void {
    $actor = currentSessionUser($db);
    if (!$actor) throw new AuthInputError('Sign in again to update your profile.',401);
    $id = (int)$actor['user_id'];
    $passwordChange = $request['action'] === 'changePassword';
    $allowed = $passwordChange ? ['action','currentPassword','newPassword','confirmPassword'] : ['action','name','photo'];
    if (array_diff(array_keys($request),$allowed)) throw new AuthInputError('Unsupported profile field.');

    $db->beginTransaction();
    $stmt = $db->prepare("SELECT a.id,a.password_hash FROM accounts a JOIN users u ON u.id=a.user_id
        WHERE u.id=? AND u.status='Active' FOR UPDATE");
    $stmt->execute([$id]);
    $account = $stmt->fetch(PDO::FETCH_ASSOC);
    if (!$account || !hash_equals($_SESSION['credential'],hash('sha256',$account['password_hash']))) {
        throw new AuthInputError('Sign in again to update your profile.',401);
    }

    if ($passwordChange) {
        $old = $request['currentPassword'] ?? null;
        $new = $request['newPassword'] ?? null;
        if (!is_string($old) || strlen($old)>1024 || !password_verify($old,$account['password_hash'])) {
            throw new AuthInputError('Current password is incorrect.');
        }
        if (!is_string($new) || $new !== ($request['confirmPassword'] ?? null) || str_contains($new,chr(0))) {
            throw new AuthInputError('Check that both new passwords match.');
        }
        validateNewPassword($new);
        if (password_verify($new,$account['password_hash'])) throw new AuthInputError('Choose a different password.');
        $hash = hashNewPassword($new);
        $db->prepare('UPDATE accounts SET password_hash=? WHERE id=?')->execute([$hash,$account['id']]);
        $db->prepare('DELETE FROM remember_tokens WHERE account_id=?')->execute([$account['id']]);
    } else {
        $name = is_string($request['name'] ?? null) ? trim($request['name']) : '';
        if (!preg_match('/^[^[:cntrl:]]{1,70}$/uD',$name)) throw new AuthInputError('Enter a name of up to 70 characters.');
        if (array_key_exists('photo',$request)) {
            if ($request['photo'] === null) {
                $db->prepare('DELETE FROM profile_photos WHERE user_id=?')->execute([$id]);
            } else {
                $photo = is_string($request['photo']) ? base64_decode($request['photo'],true) : false;
                $info = $photo ? @getimagesizefromstring($photo) : false;
                if (!$info || $info[2] !== IMAGETYPE_JPEG || $info[0] !== 256 || $info[1] !== 256 || strlen($photo)>131072) {
                    throw new AuthInputError('Invalid profile photo. Choose another image.');
                }
                $original = uploadedOriginal();
                $db->prepare('INSERT INTO profile_photos (user_id,photo) VALUES (?,?)
                    ON DUPLICATE KEY UPDATE photo=VALUES(photo)')->execute([$id,$photo]);
                // Keep each statement below the packet limit on local MySQL installations.
                $db->prepare('DELETE FROM profile_photo_chunks WHERE user_id=?')->execute([$id]);
                $insert = $db->prepare('INSERT INTO profile_photo_chunks (user_id,part,image_data) VALUES (?,?,?)');
                foreach (str_split($original, 256*1024) as $part=>$bytes) {
                    $insert->execute([$id,$part,$bytes]);
                }
            }
        }
        $db->prepare('UPDATE users SET name=?,revision=revision+1 WHERE id=?')->execute([$name,$id]);
    }
    recordActivity($db,$actor,'users',$id,'Profile update',$passwordChange?'Changed own password':'Updated own profile');
    $db->commit();
    if ($passwordChange) {
        session_regenerate_id(true);
        $_SESSION['credential'] = hash('sha256',$hash);
        $_SESSION['csrf_token'] = bin2hex(random_bytes(32));
        authRespond(200,['csrfToken'=>$_SESSION['csrf_token']]);
    }
    authRespond(200,['name'=>$name,'photo'=>profilePhoto($db,$id)]);
}
