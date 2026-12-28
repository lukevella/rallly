"use client";

import {
  ImageUpload,
  ImageUploadControl,
  ImageUploadPreview,
} from "@/components/image-upload";
import { OptimizedAvatarImage } from "@/components/optimized-avatar-image";
import {
  getAvatarUploadUrlAction,
  removeUserAvatarAction,
  updateUserAvatarAction,
} from "@/features/user/actions";
import { avatarAssetProfile } from "@/features/user/constants";
import { useFeatureFlag } from "@/lib/feature-flags/client";
import { useSafeAction } from "@/lib/safe-action/client";

function ProfilePictureUpload({
  image,
  name,
}: {
  image?: string;
  name: string;
}) {
  const getAvatarUploadUrl = useSafeAction(getAvatarUploadUrlAction);
  const updateUserAvatar = useSafeAction(updateUserAvatarAction, {
    invalidates: ["search", "eventTypes"],
  });
  const removeUserAvatar = useSafeAction(removeUserAvatarAction, {
    invalidates: ["search", "eventTypes"],
  });

  return (
    <ImageUpload>
      <ImageUploadPreview>
        <OptimizedAvatarImage src={image} name={name} size="xl" />
      </ImageUploadPreview>
      <ImageUploadControl
        profile={avatarAssetProfile}
        crop
        signUpload={(input) => getAvatarUploadUrl.executeOrThrow(input)}
        persistUpload={(imageKey) =>
          updateUserAvatar.executeOrThrow({ imageKey })
        }
        // useSafeAction reports the failure; a rejection here would
        // escape the remove transition.
        onRemove={() => removeUserAvatar.executeOrThrow().catch(() => {})}
        hasCurrentImage={!!image}
      />
    </ImageUpload>
  );
}

export function ProfilePicture({
  name,
  image,
}: {
  name: string;
  image?: string;
}) {
  const isStorageEnabled = useFeatureFlag("storage");

  if (isStorageEnabled) {
    return <ProfilePictureUpload image={image} name={name} />;
  }

  return <OptimizedAvatarImage src={image} name={name} size="lg" />;
}
