ALTER TABLE "Problem" ADD COLUMN "signature" TEXT NOT NULL DEFAULT '';

UPDATE "Problem" SET "signature" = '{"functionName":"twoSum","cpp":{"className":"Solution","returnType":"vector<int>","parameters":[{"name":"nums","type":"vector<int>&"},{"name":"target","type":"int"}]}}' WHERE "slug" = 'two-sum';
UPDATE "Problem" SET "signature" = '{"functionName":"isValid","cpp":{"className":"Solution","returnType":"bool","parameters":[{"name":"s","type":"string&"}]}}' WHERE "slug" = 'valid-parentheses';
UPDATE "Problem" SET "signature" = '{"functionName":"lengthOfLongestSubstring","cpp":{"className":"Solution","returnType":"int","parameters":[{"name":"s","type":"string&"}]}}' WHERE "slug" = 'longest-substring-without-repeating-characters';
UPDATE "Problem" SET "signature" = '{"functionName":"maxArea","cpp":{"className":"Solution","returnType":"int","parameters":[{"name":"height","type":"vector<int>&"}]}}' WHERE "slug" = 'container-with-most-water';
